// Public DOM layout derived from two saved December 2026 documents.
 // Synthetic products only. No account data, HAR, private endpoints or live requests.
import assert from 'node:assert/strict';
import { launchLocal,openPopup,cleanup,waitForValue } from './harness.mjs';
const origin='https://aliexpress.ru',storeId='1102423707',shop=origin+'/store/'+storeId;
const category=origin+'/category/327/mobile-phones/f/model=nubia-z80-ultra';
const searchCategory=category+'?brandValueIds=1609-23954&g=y&page=1';
const sku='5550000000002';
const ids=Array.from({length:6},(_,i)=>String(5550000001000+i));
const url=id=>origin+'/item/'+id+'.html?sku_id='+sku;
const card=id=>'<a href="'+url(id)+'"><div data-type="PartWrap-Text">51 432 ₽ с купоном</div><div data-type="PartWrap-Text">51 517 ₽</div><div data-type="PartWrap-Text">4.7</div><div data-type="PartWrap-Text">1 602 купили</div><div data-type="PartWrap-Text">Sample smartphone '+id+'</div><div data-type="PartWrap-Text">до 10 дней, бесплатно</div></a>';
const excluded='5550000009999',other='5550000009998';
const grid=(kind,items)=>'<div id="fixture-grid" class="red-snippet_RedSnippet__grid__fixture '+kind+'_List__grid__fixture">'+items.map(card).join('')+'</div>';
const data=widgets=>'<script id="__AER_DATA__" type="application/json">'+JSON.stringify({widgets,extParams:{userId:'PRIVATE_USER_NOT_FOR_LOG'}})+'</script>';
const shopState=data([{widgetId:'bx/SnowShopContext/1.21.0',props:{id:'7312975',name:'Sample store',shopUrl:shop,shopCreateDate:'09.11.2022',shopType:'official',sellerStats:{sellerRating:91.49,reviewsCount:3631}}}]);
const response=(body,canonical)=>({status:200,body:'<html><head>'+(canonical?'<link rel="canonical" href="'+canonical+'">':'')+'</head><body>'+body+'</body></html>'});
const requests=[];
const {ctx,close}=await launchLocal({extraHosts:{'aliexpress.ru':({url:u})=>{
  const id=u.pathname.match(/^\/item\/(\d+)\.html$/)?.[1];
  if(id){
    requests.push(id);
    return response(data([{widgetId:'bx/GlowAsyncProductContextWidget/0.16.0',props:{id,activeSkuId:sku,name:'Sample smartphone '+id}},
      {widgetId:'bx/SnowStoreContextWidget/0.0.1',props:{name:'Sample store',url:shop}}])+
      '<div class="HazeProductPrice_SnowPrice__container__fixture"><span class="HazeProductPrice_SnowPrice__mainM__fixture">51 517 ₽</span></div><div class="HazeProductCharacteristics_ProductCharacteristicsItem__item__fixture"><div class="HazeProductCharacteristics_ProductCharacteristicsItem__nameContainer__fixture"><span class="HazeProductCharacteristics_ProductCharacteristicsItem__name__fixture">Вес, г</span></div><div>750</div></div><div class="SnowProductContent_SnowProductContent__content__fixture">Fixture description</div>',url(id));
  }
  if(u.pathname.startsWith('/store/'))return response(shopState+grid('CustomSearchProductFeed',[ids[0]])+
    '<aside>'+card(excluded)+'</aside>',shop);
  if(u.pathname.startsWith('/category/'))return response(grid('RedSeoProductFeed',[ids[0],ids[3],ids[4]])+
    '<div class="SnowSearchProductFeed_List__grid__fixture">'+card(other)+'</div><aside>'+card(excluded)+'</aside>',category);
  return response('');
}}});
try{
  const {page,pop}=await openPopup(ctx,shop+'?g=true&page=1');
  await pop.getByText('Каталог магазина · товаров: 1',{exact:true}).waitFor();
  await pop.locator('#ali-listing').check();
  await pop.getByRole('button',{name:'Начать запись'}).click();
  const waitProducts=(p,n)=>waitForValue(p,async n=>{
    const s=(await chrome.storage.local.get('aliSession')).aliSession;
    return s?.active&&s.products.length===n&&s.products.every(p=>p.source==='product'&&p.price===51517)&&s.tasks.every(t=>t.state==='done');
  },n,{timeout:35000});
  await waitProducts(pop,1);
  // A lazy-loaded card appears without changing the address.
  await page.evaluate(html=>document.querySelector('#fixture-grid').insertAdjacentHTML('beforeend',html),card(ids[1]));
  await waitProducts(pop,2);
  // Store catalog page 2 via client-side navigation; first card is a duplicate.
  await page.evaluate(({html})=>{
    history.pushState({},'','?g=true&page=2');
    document.querySelector('#fixture-grid').innerHTML=html;
  },{html:card(ids[0])+card(ids[2])});
  await waitProducts(pop,3);
  const cat=await openPopup(ctx,searchCategory);
  await cat.pop.locator('section[aria-label="AliExpress"]').waitFor();
  await cat.pop.getByText('Категория',{exact:true}).waitFor();
  await waitProducts(cat.pop,5);
  await cat.page.evaluate(html=>document.querySelector('#fixture-grid').insertAdjacentHTML('beforeend',html),card(ids[5]));
  await waitProducts(cat.pop,6);
  const s=await cat.pop.evaluate(async()=>(await chrome.storage.local.get('aliSession')).aliSession);
  assert.deepEqual(new Set(s.products.map(p=>p.id)),new Set(ids));
  assert.equal(s.sellers.length,1);
  assert.equal(s.sellers[0].storeId,storeId);
  assert.equal(s.tasks.filter(t=>t.kind==='store').length,1);
  assert.ok(s.products.every(p=>p.storeId===storeId));
  assert.equal(requests.length,ids.length);
  assert.doesNotMatch(JSON.stringify(s),/PRIVATE_USER_NOT_FOR_LOG/);
  await waitForValue(cat.pop,async()=>{
    const r=await chrome.runtime.sendMessage({type:'fas/debug-read'});
    return ['store','category'].every(k=>r?.events.some(e=>e.stage==='discover'&&e.catalog===k&&e.discovered>0));
  });
  const report=await cat.pop.evaluate(()=>chrome.runtime.sendMessage({type:'fas/debug-read'}));
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE_USER_NOT_FOR_LOG|brandValueIds|SearchText/);
  await cat.pop.getByRole('button',{name:'Стоп и скачать'}).click();
  await waitForValue(cat.pop,async()=>!(await chrome.storage.local.get('aliSession')).aliSession.active);
  console.log('OK: store catalog, SPA pagination, category, lazy cards, unique details and seller, local discovery diagnostics');
}finally{await close();cleanup();}
