// Real extension lifecycle against synthetic public documents, not the live marketplace.
import assert from 'node:assert/strict';
import {assertWorkspaceCollection} from './workspace-export-assert.mjs';
import fs from 'node:fs';
import { launchLocal, openPopup, cleanup, waitForValue } from './harness.mjs';
const origin='https://aliexpress.ru';
const ids=['5550000000001','5550000000004','1_5550000000005'];
const sku='5550000000002',storeId='5550000003',shop=origin+'/store/'+storeId;
const item=id=>origin+'/item/'+id+'.html?sku_id='+sku;
const search=origin+'/wholesale?SearchText=sample&page=1';
const e=(c,t)=>'<div class="'+c+'__fixture">'+t+'</div>';
const state=widgets=>'<script id="__AER_DATA__" type="application/json">'+JSON.stringify({widgets,extParams:{userId:'PRIVATE_USER'}})+'</script>';
function detail(i){
  return '<html><body>'+state([{widgetId:'bx/GlowAsyncProductContextWidget/0.16.0',props:{id:i,activeSkuId:sku,name:'Sample phone'}},{widgetId:'bx/SnowStoreContextWidget/0.0.1',props:{name:'Sample store',url:shop,id:'123456789',positiveReviews:{percentages:91.49},description:'Входит в топ 1% лучших на AliExpress'}}])+
    e('HazeProductDescription_HazeProductDescription__name','Sample phone '+i)+
    e('HazeProductDescription_HazeProductDescription__ratingWrap','4,7')+
    e('HazeProductDescription_HazeProductDescription__buyCounter','1 602 купили')+
    e('HazeProductDescription_HazeProductDescription__anchorLink','556 отзывов')+
    e('HazeProductPrice_SnowPrice__container',e('HazeProductPrice_SnowPrice__mainM','51 517 ₽')+e('HazeProductPrice_SnowPrice__priceWithCoupon','51 432 ₽'))+
    e('HazeProductPrice_HazeProductPrice__customsFee','Таможенная пошлина ≈5 865 ₽')+
    e('RedProductDelivery_DeliveryMethodItem__item',e('RedProductDelivery_DeliveryMethodItem__datePrice','15–18 декабря '+e('RedProductDelivery_DeliveryMethodItem__groupName','в пункт выдачи')+e('RedProductDelivery_DeliveryMethodItem__price','Бесплатно'))) +
    e('SnowProductContent_SnowProductContent__content','<p>Detailed product description.</p>')+
    e('HazeProductCharacteristics_ProductCharacteristicsItem__item',e('HazeProductCharacteristics_ProductCharacteristicsItem__nameContainer',e('HazeProductCharacteristics_ProductCharacteristicsItem__name','Название бренда'))+'<a>Sample</a>')+
    '</body></html>';
}
const storeHtml='<html><body>'+state([{widgetId:'bx/SnowShopContext/1.21.0',props:{name:'Sample store',sellerId:'123456789',shopCreateDate:'09.11.2022',sellerStats:{sellerRating:91.49,deliveredOrdersCount:'4542',reviewsCount:3631,productsRating:4.7,averageShippingTimeDays:1}}}])+'</body></html>';
const cards=ids.map(id=>'<a href="'+item(id)+'"><div>51 517 ₽</div><h2>Sample phone</h2><div>4.7</div></a>').join('');
let blocked=true;
const requests=[];
const handle=({url:u,headers})=>{
  const productId=u.pathname.match(/^\/item\/((?:1_)?\d+)\.html$/)?.[1];
  if(productId||u.pathname.startsWith('/store/'))requests.push({path:u.pathname,at:Date.now(),type:headers['sec-fetch-dest']==='document'?'document':'fetch'});
  if(blocked&&productId===ids[1])return {status:429,headers:{'retry-after':'1'},body:'Rate limited'};
  const html=productId?detail(productId):u.pathname.startsWith('/store/')?storeHtml:
    '<html><body>'+e('SnowSearchProductFeed_List__grid',cards)+'<aside><a href="'+item('5550000000999')+'">Recommendation</a></aside></body></html>';
  return {status:200,body:html};
};
const {ctx,close}=await launchLocal({extraHosts:{'aliexpress.ru':handle}});
try{
  const {pop,page}=await openPopup(ctx,search);
  pop.on('pageerror',error=>console.error('Ali popup page error:',error.message));
  pop.on('console',message=>{if(message.type()==='error')console.error('Ali popup console:',message.text());});
  await pop.locator('section[aria-label="AliExpress"]').waitFor();
  await pop.locator('#ali-format').selectOption('json');
  assert.equal(await pop.locator('#ali-listing').isChecked(),true);
  assert.equal(await pop.getByRole('button',{name:'Копировать',exact:true}).count(),0,'listing must not silently export incomplete previews');
  assert.equal(await pop.getByRole('button',{name:'Скачать',exact:true}).count(),0);
  await pop.getByRole('button',{name:'Начать запись'}).click();
  const readSession=()=>pop.evaluate(async()=>(await globalThis.__fasReadRecording('aliSession')));
  const waitState=async(predicate,label,timeout=30000)=>{
    const end=Date.now()+timeout;let s;
    while(Date.now()<end){s=await readSession();if(predicate(s))return s;await pop.waitForTimeout(200);}
    throw Error(label+': '+JSON.stringify({paused:s?.paused,error:s?.lastError,tasks:s?.tasks?.map(t=>({url:t.url,state:t.state,error:t.error})),requests}));
  };
  const paused=await waitState(s=>s?.paused&&s.products.length===3&&s.tasks?.some(t=>t.state==='failed'),'Expected pause after second product');
  assert.match(paused.lastError??'',/HTTP 429/,JSON.stringify({tasks:paused.tasks,requests}));
  assert.equal(paused.products.filter(p=>p.source==='product').length,1,'first product must be fully parsed before pause');
  assert.equal(requests.filter(r=>r.path.includes(ids[2])).length,0,'must not continue after 429');
  assert.equal(requests.filter(r=>r.path.includes(ids[0])).length,1);
  assert.equal(requests.filter(r=>r.path.includes(ids[1])).length,1);
  await pop.waitForTimeout(1400);
  blocked=false;
  await pop.getByRole('button',{name:'Продолжить / повторить'}).click();
  await waitState(s=>s?.products.length===3&&s.products.every(p=>p.source==='product')&&s.tasks?.length===4&&s.tasks.every(t=>t.state==='done')&&s.sellers?.[0]?.joinedAt==='2022-11-09','Expected complete product and store queue');
  assert.equal(requests.filter(r=>r.path===new URL(shop).pathname).length,1,'each unique seller read once');
  assert.equal(requests.filter(r=>r.path.includes('5550000000999')).length,0,'recommendations outside grid excluded');
  assert.equal(requests.filter(r=>r.type==='document').length,0,'no manual product navigation required');
  for(let i=1;i<requests.length;i++)assert.ok(requests[i].at-requests[i-1].at>=1100,'requests must be paced');
  await pop.waitForFunction(async()=>await chrome.action.getBadgeText({})==='3');
  // Stale popup stop commands must not affect the current recording.
  await pop.evaluate(async()=>{
    const before=await globalThis.__fasReadRecording('aliSession');
    if(!before?.active)throw Error('Expected active fixture');
    const reply=await chrome.runtime.sendMessage({type:'fas/ali-stop',sessionId:'obsolete-fixture'});
    if(reply?.error!=='RECORDING_CHANGED')throw Error('Stale stop was not rejected');
    const after=await globalThis.__fasReadRecording('aliSession');
    if(!after?.active||after.id!==before.id)throw Error('Stale stop altered recording');
  });
  const dl=pop.waitForEvent('download',{timeout:15000});dl.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const download=await dl.catch(async error=>{console.error('Ali export UI after timeout:',(await pop.locator('body').innerText()).slice(0,2000));throw error;});
  assert.match(download.suggestedFilename(),/^AliExpress - .+ - .+\.json$/);
  const json=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  assert.equal(json.products.length,3);assert.equal(json.sellers.length,1);
  assert.equal(json.sellers[0].reviewsCount,3631);assert.equal(json.collection.productsRead,3);
  assert.equal(json.collection.pending,0);assert.equal(json.collection.failed,0);
  for(const p of json.products){assert.equal(p.couponPriceWithCustoms,57297);assert.equal(p.reviewCount,556);assert.equal(p.ordersCount,1602);assert.equal(p.rating,4.7);assert.equal(p.deliveries[0].price,0);assert.equal(p.characteristics[0].value,'Sample');assert.match(p.description,/Detailed product description/);assert.equal(p.storeId,storeId);}
  assert.doesNotMatch(JSON.stringify(json),/PRIVATE_USER/);
  await assertWorkspaceCollection(ctx,'ali',json);
  await pop.waitForFunction(async()=>await chrome.action.getBadgeText({})==='');
  console.log('✓ AliExpress automatic full listing enrichment, seller deduplication, 429 pause/resume, pacing, badge and JSON export');
  // The same installed extension must also support a strictly DOM-only mode.
  const beforeFast=requests.length,key='fastListing:ali';
  await pop.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__quickListing=text;}}});});
  await pop.getByRole('button',{name:'Копировать текущую выдачу'}).click();
  await pop.waitForFunction(()=>typeof window.__quickListing==='string');
  const quick=await pop.evaluate(()=>window.__quickListing);
  assert.equal(quick.split('\n').length,3);assert.match(quick,/Sample phone — 51\s*517 ₽/);
  await pop.getByRole('combobox',{name:'Режим сбора'}).selectOption('fast');
  await pop.getByRole('button',{name:'Начать быстрый сбор'}).click();
  await waitForValue(pop,async key=>(await globalThis.__fasReadRecording(key))?.rows?.length===3,key,{timeout:15000});
  const initial=await pop.evaluate(async key=>await globalThis.__fasReadRecording(key),key);
  assert.deepEqual(initial.rows.map(r=>r.product.id),ids);
  // A URL-only SPA change to a product must pause even though the old DOM
  // is still mounted and the sender is no longer a listing page.
  await page.evaluate(url=>history.pushState({},'',url),item(ids[0]));
  await waitForValue(pop,async key=>{const s=await globalThis.__fasReadRecording(key);return s?.active&&s.paused&&s.lastError==='SOURCE_CHANGED';},key,{timeout:15000});
  await page.evaluate(url=>history.pushState({},'',url),search);
  await pop.reload();
  await pop.getByRole('button',{name:'Продолжить запись',exact:true}).click();
  await waitForValue(pop,async key=>{const s=await globalThis.__fasReadRecording(key);return s?.active&&!s.paused;},key,{timeout:15000});
  const fastDownload=pop.waitForEvent('download',{timeout:15000});fastDownload.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const fast=JSON.parse(fs.readFileSync(await (await fastDownload).path(),'utf8'));
  assert.equal(fast.collection.mode,'listing_only');
  assert.equal(fast.collection.detailsRequested,0);
  assert.deepEqual(fast.products.map(p=>p.id),ids);
  assert.equal(requests.length,beforeFast,'quick and fast listing modes must not request product or seller details');
  console.log('✓ AliExpress quick copy, fast listing, SPA source pause/resume and zero detail requests');

}finally{await close();cleanup();}

