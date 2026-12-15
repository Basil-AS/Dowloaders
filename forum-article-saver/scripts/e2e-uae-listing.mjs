// Installed Chromium extension with synthetic UAE catalog/product pages; no live store requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {launch,openPopup,cleanup,waitForValue,popupUrl} from './harness.mjs';
import {assertPopupSurface} from './popup-layout-assert.mjs';

const origin='https://uae.emaxme.com';
const listing=origin+'/shop-laptoptabletandcomputeraccessories-laptops';
const product=origin+'/buy-hp-test-laptop-p-01ABC.html';
const ctx=await launch();
try{
  // Use a deterministic same-day reference rate; never depend on live FX in E2E.
  const seed=await ctx.newPage();await seed.goto(popupUrl);
  await seed.evaluate(async()=>{
    const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    await chrome.storage.local.set({'fx:cbr-rates':{rates:{AED:25,EUR:100},effectiveDate:date,requestDate:date,fetchedAt:Date.now(),source:'cbr'}});
  });await seed.close();
  await ctx.route(origin+'/**',route=>{
    const url=new URL(route.request().url());
    if(url.pathname.startsWith('/buy-'))return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:`<html><head><title>HP Test Laptop</title><meta property="product:id" content="01ABC"><meta property="product:price:amount" content="2499"><meta property="product:availability" content="in stock"><meta property="product:brand" content="HP"><meta property="product:description" content="Test product description"></head><body><h1>HP Test Laptop</h1></body></html>`});
    return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:`<html><head><title>Laptops</title></head><body><main><div class="product-item" data-product-id="01ABC"><a href="${product}"><h2>HP Test Laptop</h2></a><span class="price">AED 2,499</span></div><section class="recommendations"><div class="product-item"><a href="${origin}/buy-rec-laptop-p-02DEF.html"><h2>Recommended laptop</h2></a></div></section></main></body></html>`});
  });
  const {pop}=await openPopup(ctx,listing);
  await pop.getByText('HP Test Laptop').first().waitFor();
  await pop.evaluate(async()=>chrome.storage.sync.set({settings:{format:'json',lang:'ru'}}));
  await pop.reload();
  await pop.getByText('HP Test Laptop').first().waitFor();
  await pop.locator('.fx-equivalent[data-currency="AED"]').waitFor();
  await pop.setViewportSize({width:380,height:560});
  await assertPopupSurface(pop,'.market-panel');
  assert.match((await pop.locator('.fx-equivalent').first().innerText()).replace(/\s/g,''),/62475₽/);
  assert.match(await pop.locator('.fx-note').innerText(),/ЦБ РФ/);
  await pop.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__analysisPrompt=text;}}});});
  await pop.getByRole('button',{name:'Копировать промпт для ИИ'}).click();
  assert.match(await pop.evaluate(()=>window.__analysisPrompt),/SKU\/URL/);
  assert.match(await pop.evaluate(()=>window.__analysisPrompt),/состава/);
  await pop.getByRole('button',{name:'Начать запись выдачи'}).click();
  const key='uaeSession:emax';
  await waitForValue(pop,async key=>(await globalThis.__fasReadRecording(key))?.tasks?.length===1,key,{timeout:15000});
  await waitForValue(pop,async key=>{
    const s=(await globalThis.__fasReadRecording(key));return s?.products?.some(p=>p.sku==='01ABC'&&p.source==='product'&&p.price===2499&&p.brand==='HP');
  },key,{timeout:30000});
  const saved=await pop.evaluate(async key=>(await globalThis.__fasReadRecording(key)),key);
  assert.equal(saved.tasks.length,1);assert.equal(saved.tasks[0].state,'done');assert.equal(saved.products.length,1);
  assert.equal(saved.products[0].sourceUrl,listing);assert.equal(saved.products[0].description,'Test product description');
  const switcher=pop.locator('#retail-collect-listings');
  await switcher.uncheck();
  await waitForValue(pop,async key=>(await globalThis.__fasReadRecording(key))?.listingEnabled===false,key);
  await switcher.check();
  await waitForValue(pop,async key=>(await globalThis.__fasReadRecording(key))?.listingEnabled===true,key);
  const resumed=await pop.evaluate(async key=>(await globalThis.__fasReadRecording(key)),key);
  assert.equal(resumed.id,saved.id);
  assert.deepEqual(resumed.tasks,saved.tasks);
  assert.deepEqual(resumed.products,saved.products);
  const download=pop.waitForEvent('download',{timeout:15000});download.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const file=await download,data=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
  assert.equal(data.collection.completed,1);assert.equal(data.products[0].sku,'01ABC');
  assert.equal(data.products[0].currency,'AED');assert.equal(data.products[0].price,2499);
  assert.ok(!JSON.stringify(data).includes('62475')&&!JSON.stringify(data).includes('fx:cbr-rates'),'UI conversion must never enter export');
  console.log('✓ UAE listing watcher, recommendation exclusion, queued same-store detail fetch, persistent progress and JSON export');
}finally{await ctx.close();cleanup();}
