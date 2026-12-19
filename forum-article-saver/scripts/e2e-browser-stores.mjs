// Public storefront URLs, deterministic package responses; not live store acceptance.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {launch,cleanup,optionsUrl} from './harness.mjs';
import {fixtureCrx,fixtureExtensionZip} from '../src/stores/browser-package-fixture.mjs';
const signed=await fixtureCrx(),id=signed.id,slug='example-addon';
const zip=Buffer.from(await (await fixtureExtensionZip()).arrayBuffer());
const crx=Buffer.from(await signed.blob.arrayBuffer());
const ctx=await launch();
const sha=b=>createHash('sha256').update(b).digest('hex');
try{
  const variants=[
    ['chrome','https://chromewebstore.google.com/detail/example/'+id,id,'crx','https://clients2.google.com/service/update2/crx','https://clients2.googleusercontent.com/crx/blobs/example/file.crx',crx],
    ['firefox','https://addons.mozilla.org/en-US/firefox/addon/'+slug+'/',slug,'xpi','https://addons.mozilla.org/api/v5/addons/addon/'+slug+'/','https://addons.mozilla.org/firefox/downloads/file/123/example.xpi',zip],
    ['edge','https://microsoftedge.microsoft.com/addons/detail/example/'+id,id,'crx','https://edge.microsoft.com/extensionwebstorebase/v1/crx','https://msedgeextensions.sf.tlu.dl.delivery.mp.microsoft.com/file.crx',crx],
  ];
  for(const [store,listing,key,ext,api,file,body] of variants){
    let requests=0;
    await ctx.route(url=>url.origin+url.pathname===api,route=>{
      requests++;
      if(store==='firefox')return route.fulfill({json:{slug,current_version:{version:'1.2.3',file:{url:file,hash:'sha256:'+sha(body),size:body.length}}}});
      assert.match(new URL(route.request().url()).searchParams.get('x'),new RegExp('id='+id));
      return route.fulfill({contentType:'application/xml',body:'<gupdate><app appid="'+id+'"><updatecheck codebase="'+file+'" status="ok" version="1.2.3" hash_sha256="'+sha(body)+'" size="'+body.length+'"/></app></gupdate>'});
    });
    await ctx.route(file,route=>{requests++;return route.fulfill({contentType:ext==='xpi'?'application/x-xpinstall':'application/x-chrome-extension',body});});
    // The real Chrome Web Store is a privileged browser origin; intercepting
    // its top-level navigation can close the fixture Chromium process. Test
    // the installed downloader through its supported URL entry, without
    // changing production permissions or fabricating a store tab.
    // Store URL detection and popup opt-in are covered by unit tests.
    // Native toolbar/store-page behavior remains a separate live QA gate.
    const tab=await ctx.newPage(),entry=new URL('store.html',optionsUrl);
    await tab.goto(entry.href);
    const input=tab.locator('#listing-url');
    await input.waitFor();
    await input.fill('https://example.test/unsupported');
    await tab.locator('button[type=submit]').click();
    await tab.getByRole('status').filter({hasText:'Этот адрес не поддерживается.'}).waitFor();
    assert.equal(new URL(tab.url()).search,'');
    assert.equal(requests,0);
    await input.fill(listing);
    await Promise.all([tab.waitForURL(url=>url.search==='?store='+store+'&id='+key),tab.locator('button[type=submit]').click()]);
    await tab.locator('h1').waitFor();
    assert.equal(await tab.locator('h1').innerText(),key);
    assert.equal(requests,0);
    await tab.locator('button.primary').click();
    const link=tab.locator('a[download]');
    try{await link.waitFor({timeout:15000});}catch(error){console.error('Browser package stage:',await tab.locator('[role=status]').innerText());throw error;}
    assert.equal(requests,2);assert.equal(await link.getAttribute('download'),key+'-1.2.3.'+ext);
    assert.equal(await tab.getByText('Подписи CRX3 и ID ключа расширения проверены',{exact:true}).count(),ext==='crx'?1:0);
    const saving=tab.waitForEvent('download');saving.catch(()=>{});await link.click();
    const saved=await saving;assert.deepEqual(await readFile(await saved.path()),body);
    assert.equal(new URL(tab.url()).protocol,'chrome-extension:');
    if(process.env.FAS_LAYOUT_SHOTS&&store==='firefox')await tab.screenshot({path:process.env.FAS_LAYOUT_SHOTS+'/browser-store-xpi.png'});
    await tab.close();
  }
  console.log('Chrome, Firefox and Edge fixture packages via URL entry: explicit download, original bytes and no installer navigation; live storefront access is not tested');
}finally{await ctx.close();cleanup();}
