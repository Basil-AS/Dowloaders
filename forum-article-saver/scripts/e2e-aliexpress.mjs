// Real extension lifecycle with synthetic AliExpress.ru pages; no live marketplace calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, openPopup, cleanup } from './harness.mjs';
const origin='https://aliexpress.ru';
const id='5550000000001',sku='5550000000002',storeId='5550000003',id2='5550000000004';
const first=origin+'/item/'+id+'.html?sku_id='+sku;
const second=origin+'/item/'+id2+'.html?sku_id='+sku;
const shop=origin+'/store/'+storeId;
const search=origin+'/wholesale?SearchText=phone';
const e=(c,t)=>'<div class="'+c+'__fixture">'+t+'</div>';
const state=(widgets)=>'<script id="__AER_DATA__" type="application/json">'+JSON.stringify({widgets,extParams:{userId:'PRIVATE_USER'}})+'</script>';
function detail(i){
  return '<html><body>'+state([{widgetId:'bx/GlowAsyncProductContextWidget/0.16.0',props:{id:i,activeSkuId:sku,name:'Sample phone'}},{widgetId:'bx/SnowStoreContextWidget/0.0.1',props:{name:'Sample store',url:shop,id:'123456789',positiveReviews:{percentages:91.49},description:'Входит в топ 1% лучших на AliExpress'}}])+
    e('HazeProductDescription_HazeProductDescription__name','Sample phone '+i)+
    e('HazeProductDescription_HazeProductDescription__buyCounter','1 602 купили')+
    e('HazeProductDescription_HazeProductDescription__anchorLink','556 отзывов')+
    e('HazeProductPrice_SnowPrice__container',e('HazeProductPrice_SnowPrice__mainM','51 517 ₽')+e('HazeProductPrice_SnowPrice__priceWithCoupon','51 432 ₽'))+
    e('HazeProductPrice_HazeProductPrice__customsFee','Таможенная пошлина ≈5 865 ₽')+
    '<a href="'+second+'" target="_blank">Second card</a><a href="'+shop+'" target="_blank">Store profile</a></body></html>';
}
const storeHtml='<html><body>'+state([{widgetId:'bx/SnowShopContext/1.21.0',props:{name:'Sample store',sellerId:'123456789',shopCreateDate:'09.11.2022',sellerStats:{sellerRating:91.49,deliveredOrdersCount:'4542',reviewsCount:3631,productsRating:4.7,averageShippingTimeDays:1}}}])+'</body></html>';
const listCard='<a class="SnowSearchProductFeed_List__universalSnippetLink__fixture" href="'+second+'"><div>51 517 ₽</div><div title="Sample phone">Sample phone</div><div>4.7</div></a>';
const ctx=await launch();
try{
  await ctx.route(origin+'/**',route=>{
    const u=new URL(route.request().url());
    const html=u.pathname.startsWith('/item/')?detail(u.pathname.split('/')[2].split('.')[0]):u.pathname.startsWith('/store/')?storeHtml:
      '<html><body>'+e('SnowSearchProductFeed_List__grid',listCard)+'</body></html>';
    return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
  });
  const {page,pop}=await openPopup(ctx,first);
  await pop.locator('section[aria-label="AliExpress"] .ozon-title').waitFor();
  assert.match(await pop.locator('section[aria-label="AliExpress"]').innerText(),/51\s*517/);
  assert.match(await pop.locator('section[aria-label="AliExpress"]').innerText(),/5\s*865/);
  await pop.locator('#ali-format').selectOption('json');
  await pop.locator('#ali-listing').check();
  await pop.getByRole('button',{name:'Начать запись'}).click();
  const waitCount=n=>pop.waitForFunction(async n=>(await chrome.storage.local.get('aliSession')).aliSession?.products?.length===n,n,{timeout:15000});
  await waitCount(1);
  await pop.waitForFunction(async()=>await chrome.action.getBadgeText({})==='1');
  const list=await ctx.newPage();await list.goto(search);
  await waitCount(2);
  const next=ctx.waitForEvent('page');await page.getByText('Second card').click();const p2=await next;await p2.waitForLoadState();
  await pop.waitForFunction(async id=>(await chrome.storage.local.get('aliSession')).aliSession?.products?.some(p=>p.id===id&&p.source==='product'),id2);
  await p2.evaluate(()=>{const d=document.createElement('div');d.className='SnowProductContent_SnowProductContent__content__fixture';d.textContent='Late description';document.body.append(d);});
  await p2.bringToFront();
  await pop.waitForFunction(async id=>(await chrome.storage.local.get('aliSession')).aliSession?.products?.find(p=>p.id===id)?.description==='Late description',id2,{timeout:15000});
  const st=await ctx.newPage();await st.goto(shop);
  await pop.waitForFunction(async()=>(await chrome.storage.local.get('aliSession')).aliSession?.sellers?.[0]?.joinedAt==='2022-11-09');
  await pop.bringToFront();const dl=pop.waitForEvent('download',{timeout:15000});dl.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const download=await dl;const json=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  assert.equal(json.products.length,2);assert.equal(json.sellers.length,1);
  assert.equal(json.sellers[0].reviewsCount,3631);assert.equal(json.products.find(p=>p.id===id2).description,'Late description');
  assert.equal(json.products.find(p=>p.id===id).couponPriceWithCustoms,57297);
  assert.doesNotMatch(JSON.stringify(json),/PRIVATE_USER/);
  await pop.waitForFunction(async()=>await chrome.action.getBadgeText({})==='');
  console.log('✓ AliExpress popup, listing previews, product enrichment, multi-tab recording, merchant deduplication, badge and JSON export');
}finally{await ctx.close();cleanup();}
