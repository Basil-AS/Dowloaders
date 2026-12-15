// Public storefront URLs, deterministic package responses; not live store acceptance.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {launch,cleanup,openPopup} from './harness.mjs';
import {fixtureApk} from '../src/stores/rustore-fixture.mjs';
const ctx=await launch(),id='abcdefghijklmnopabcdefghijklmnop',slug='example-addon';
const zip=Buffer.from(await (await fixtureApk()).arrayBuffer());
const crx=Buffer.concat([Buffer.from([67,114,50,52,3,0,0,0,1,0,0,0,1]),zip]);
const sha=b=>createHash('sha256').update(b).digest('hex');
try{
  const variants=[
    ['chrome','https://chromewebstore.google.com/detail/example/'+id,id,'crx','https://clients2.google.com/service/update2/crx','https://clients2.googleusercontent.com/crx/blobs/example/file.crx',crx],
    ['firefox','https://addons.mozilla.org/en-US/firefox/addon/'+slug+'/',slug,'xpi','https://addons.mozilla.org/api/v5/addons/addon/'+slug+'/','https://addons.mozilla.org/firefox/downloads/file/123/example.xpi',zip],
    ['edge','https://microsoftedge.microsoft.com/addons/detail/example/'+id,id,'crx','https://edge.microsoft.com/extensionwebstorebase/v1/crx','https://msedgeextensions.sf.tlu.dl.delivery.mp.microsoft.com/file.crx',crx],
  ];
  for(const [store,listing,key,ext,api,file,body] of variants){
    let requests=0;
    await ctx.route(listing,route=>route.fulfill({contentType:'text/html',body:'<main>Extension fixture</main>'}));
    await ctx.route(url=>url.origin+url.pathname===api,route=>{
      requests++;
      if(store==='firefox')return route.fulfill({json:{slug,current_version:{version:'1.2.3',file:{url:file,hash:'sha256:'+sha(body),size:body.length}}}});
      assert.match(new URL(route.request().url()).searchParams.get('x'),new RegExp('id='+id));
      return route.fulfill({contentType:'application/xml',body:'<gupdate><app appid="'+id+'"><updatecheck codebase="'+file+'" status="ok" version="1.2.3" hash_sha256="'+sha(body)+'" size="'+body.length+'"/></app></gupdate>'});
    });
    await ctx.route(file,route=>{requests++;return route.fulfill({contentType:ext==='xpi'?'application/x-xpinstall':'application/x-chrome-extension',body});});
    const {pop,page}=await openPopup(ctx,listing);
    assert.equal(requests,0);
    const opening=ctx.waitForEvent('page');await pop.getByRole('button',{name:'Скачать '+ext.toUpperCase()}).click();
    const tab=await opening;await tab.locator('h1').waitFor();
    assert.equal(new URL(tab.url()).search,'?store='+store+'&id='+key);
    assert.equal(requests,0);await pop.close();await page.close();
    await tab.locator('button.primary').click();
    const link=tab.locator('a[download]');
    try{await link.waitFor({timeout:15000});}catch(error){console.error('Browser package stage:',await tab.locator('[role=status]').innerText());throw error;}
    assert.equal(requests,2);assert.equal(await link.getAttribute('download'),key+'-1.2.3.'+ext);
    const saving=tab.waitForEvent('download');saving.catch(()=>{});await link.click();
    const saved=await saving;assert.deepEqual(await readFile(await saved.path()),body);
    assert.equal(new URL(tab.url()).protocol,'chrome-extension:');
    if(process.env.FAS_LAYOUT_SHOTS&&store==='firefox')await tab.screenshot({path:process.env.FAS_LAYOUT_SHOTS+'/browser-store-xpi.png'});
    await tab.close();
  }
  console.log('Chrome, Firefox and Edge fixture packages: explicit download, original bytes and no installer navigation');
}finally{await ctx.close();cleanup();}
