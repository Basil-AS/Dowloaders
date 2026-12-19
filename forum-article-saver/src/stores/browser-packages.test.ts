import {describe,it,expect,vi} from 'vitest';
import {browserPackageFetch,crxUpdateUrl,parseCrxUpdate,parseAmoUpdate,downloadBrowserPackage,inspectBrowserPackage} from './browser-packages';
import {fixtureCrx,fixtureExtensionZip} from './browser-package-fixture.mjs';
const id='abcdefghijklmnopabcdefghijklmnop',slug='example-addon',cdn='https://clients2.googleusercontent.com/crx/blobs/example/file.crx',amo='https://addons.mozilla.org/firefox/downloads/file/123/example.xpi',edge='https://msedgeextensions.sf.tlu.dl.delivery.mp.microsoft.com/file.crx';
const hash=async(blob:Blob)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
const xml=(url:string,checksum:string,size:number,key=id)=>'<gupdate xmlns="http://www.google.com/update2/response"><app appid="'+key+'"><updatecheck status="ok" codebase="'+url+'" version="1.2.3" hash_sha256="'+checksum+'" size="'+size+'"/></app></gupdate>';
const context=(fetcher:typeof fetch)=>({fetch:fetcher,signal:new AbortController().signal,progress:vi.fn()});
describe('browser package download',()=>{
  it('uses the official update endpoints and only validated identities',()=>{
    const u=new URL(crxUpdateUrl('chrome',id,'143.0.1.2'));
    expect(u.origin).toBe('https://clients2.google.com');expect(u.searchParams.get('x')).toContain('id='+id);
    expect(new URL(crxUpdateUrl('edge',id,'143.0.1.2')).origin).toBe('https://edge.microsoft.com');
    expect(()=>crxUpdateUrl('chrome','../','143.0.1.2')).toThrow();
  });
  it.each([['chrome',cdn],['edge',edge]] as const)('preserves CRX bytes and checks the published digest (%s)',async(store,url)=>{
    const {blob:packageFile,id:fixtureId}=await fixtureCrx(),digest=await hash(packageFile);
    const fetcher=vi.fn(async(input:RequestInfo|URL)=>String(input)===url?new Response(await packageFile.arrayBuffer()):new Response(xml(url,digest,packageFile.size,fixtureId)));
    const result=await downloadBrowserPackage(store,fixtureId,context(fetcher));
    expect(result.filename).toBe(fixtureId+'-1.2.3.crx');expect(result.hashMatched).toBe(true);
    expect(result.identitySignatureVerified).toBe(true);
    expect(await result.blob.arrayBuffer()).toEqual(await packageFile.arrayBuffer());
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('checks XPI hash, identity, size and original bytes',async()=>{
    const zip=await fixtureExtensionZip(),digest=await hash(zip);
    const metadata={slug,current_version:{version:'2.0',file:{url:amo,hash:'sha256:'+digest,size:zip.size}}};
    const fetcher=vi.fn(async(input:RequestInfo|URL)=>String(input)===amo?new Response(await zip.arrayBuffer()):new Response(JSON.stringify(metadata)));
    const result=await downloadBrowserPackage('firefox',slug,context(fetcher));
    expect(result.filename).toBe(slug+'-2.0.xpi');expect(result.hashMatched).toBe(true);expect(result.identitySignatureVerified).toBeUndefined();
    expect(await result.blob.arrayBuffer()).toEqual(await zip.arrayBuffer());
    metadata.current_version.file.hash='sha256:'+'0'.repeat(64);
    await expect(downloadBrowserPackage('firefox',slug,context(fetcher))).rejects.toThrow('Контрольная сумма');
  });
  it('rejects bad identity, untrusted host, invalid digest and truncated archives',async()=>{
    expect(()=>parseCrxUpdate('chrome',id,xml('https://example.test/x.crx','a'.repeat(64),100))).toThrow();
    expect(()=>parseCrxUpdate('chrome',id,xml(cdn,'a'.repeat(64),100,'other'))).toThrow();
    expect(()=>parseCrxUpdate('chrome',id,'<!DOCTYPE gupdate>'+xml(cdn,'a'.repeat(64),100))).toThrow();
    expect(()=>parseAmoUpdate(slug,{slug,current_version:{file:{url:amo,hash:'sha1:abc'}}})).toThrow();
    await expect(inspectBrowserPackage(new Blob(['<html>']), 'chrome')).rejects.toThrow();
    await expect(inspectBrowserPackage((await fixtureCrx()).blob.slice(0,50),'edge')).rejects.toThrow();
  });
  it('omits credentials and rejects disallowed URLs, cancellation and redirected final origins',async()=>{
    const abort=new AbortController(),request=vi.fn(async()=>new Response('ok'));
    const fetcher=browserPackageFetch('chrome',abort.signal,request);
    await expect(fetcher('https://example.test/')).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await fetcher(cdn,{redirect:'follow',credentials:'include',method:'POST'});
    expect(request).toHaveBeenCalledWith(cdn,expect.objectContaining({method:'GET',credentials:'omit',referrerPolicy:'no-referrer',redirect:'follow'}));
    abort.abort();await expect(fetcher(cdn)).rejects.toThrow();
    const response=new Response('ok');Object.defineProperty(response,'url',{value:'https://example.test/file.crx'});
    await expect(browserPackageFetch('chrome',new AbortController().signal,vi.fn(async()=>response))(cdn)).rejects.toThrow();
  });
});

it('rejects a valid CRX for another extension even if the response hash matches',async()=>{
  const {blob,id:fixtureId}=await fixtureCrx(),digest=await hash(blob);
  const other=fixtureId[0]==='a'?'b'+fixtureId.slice(1):'a'+fixtureId.slice(1);
  const fetcher=vi.fn(async(input:RequestInfo|URL)=>String(input)===cdn?new Response(await blob.arrayBuffer()):new Response(xml(cdn,digest,blob.size,other)));
  await expect(downloadBrowserPackage('chrome',other,context(fetcher))).rejects.toThrow(/CRX3/);
});
