// Installed extension: fast capture must never make product-detail requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {launch,openPopup,cleanup,waitForValue} from './harness.mjs';
const ctx=await launch();
try{
  const origin='https://www.ozon.ru',listing=origin+'/search/?text=sample';
  let detailRequests=0;
  const tile=id=>'<div class="tile-root"><a href="/product/example-'+id+'/"><span class="tsBody500Medium">Example '+id+'</span></a><span class="tsHeadline500Medium">900 ₽</span></div>';
  await ctx.route(origin+'/**',route=>{
    if(new URL(route.request().url()).pathname.startsWith('/product/')){detailRequests++;return route.fulfill({status:500,body:'Unexpected detail request'});}
    const next=new URL(route.request().url()).searchParams.get('text')==='another';
    return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<main><div data-widget="searchResultsV2" id="results">'+tile(next?'123456792':'123456789')+'<div data-widget="recommendation">'+tile('123456790')+'</div></div></main>'});
  });
  const {pop,page}=await openPopup(ctx,listing);
  await pop.evaluate(async()=>chrome.storage.sync.set({settings:{format:'json',lang:'ru'}}));
  await pop.reload();
  await pop.getByRole('button',{name:'Только выдача',exact:true}).click();
  await pop.getByRole('button',{name:'Начать быстрый сбор'}).click();
  const key='fastListing:ozon';
  await waitForValue(pop,async key=>(await chrome.storage.local.get(key))[key]?.rows?.length===1,key,{timeout:15000});
  await page.evaluate(()=>document.querySelector('#results').insertAdjacentHTML('beforeend','<div class="tile-root"><a href="/product/example-123456791/"><span class="tsBody500Medium">Second example</span></a><span class="tsHeadline500Medium">999 ₽</span></div>'));
  await waitForValue(pop,async key=>(await chrome.storage.local.get(key))[key]?.rows?.length===2,key,{timeout:15000});
  await pop.getByRole('button',{name:'Пауза',exact:true}).click();
  await waitForValue(pop,async key=>(await chrome.storage.local.get(key))[key]?.paused,key);
  const full=await pop.evaluate(()=>chrome.runtime.sendMessage({type:'fas/ozon-start',enabled:true}));
  assert.match(full.error,/STOP_LISTING_ONLY/);
  await pop.getByRole('button',{name:'Продолжить',exact:true}).click();
  await waitForValue(pop,async key=>!(await chrome.storage.local.get(key))[key]?.paused,key);
  const previous=await pop.evaluate(async key=>(await chrome.storage.local.get(key))[key].id,key);
  await page.goto(origin+'/search/?text=another');
  await pop.reload();
  await pop.getByRole('button',{name:'Добавить эту выдачу к записи'}).click();
  await waitForValue(pop,async key=>(await chrome.storage.local.get(key))[key]?.rows?.length===3,key,{timeout:15000});
  assert.equal(await pop.evaluate(async key=>(await chrome.storage.local.get(key))[key].id,key),previous);
  const download=pop.waitForEvent('download',{timeout:15000});download.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const data=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));
  assert.equal(detailRequests,0);
  assert.equal(data.collection.mode,'listing_only');
  assert.equal(data.collection.detailsRequested,0);
  assert.deepEqual(data.products.map(p=>p.sku),['123456789','123456791','123456792']);
  assert.ok(data.products.every(p=>p.price===null&&p.source==='listing'));
  console.log('Fast listing: primary scope, scroll, pause/resume, mode lock, no detail requests and JSON export');
}finally{await ctx.close();cleanup();}
