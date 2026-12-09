// Real packaged extension with delayed client-side price and canonical redirects.
// Synthetic fixture only, no requests to actual AliExpress.
import assert from 'node:assert/strict';
import { launchLocal,openPopup,optionsUrl,cleanup,waitForValue } from './harness.mjs';
const id='5550000000001',sku='5550000000002',origin='https://aliexpress.ru',url=origin+'/item/'+id+'.html?sku_id='+sku;
const key='priceWatch:ali:'+id+':'+sku;
let price=1200,mode='normal';
const requests=[];
const handle=({url:u,headers})=>{
  if(u.pathname==='/favicon.ico')return {status:204,body:''};
  requests.push({host:u.hostname,dest:headers['sec-fetch-dest'],path:u.pathname,mode});
  if(mode==='blocked')return {status:429,body:'<html><head><title>429 Too many requests</title></head><body>Too many requests</body></html>'};
  if(headers['sec-fetch-dest']!=='document')return {status:403,body:'Document navigation required'};
  if(mode==='alias'&&u.hostname==='aliexpress.ru')return {status:302,headers:{location:'https://www.aliexpress.ru/item/'+id+'.html'},body:''};
  const active=mode==='wrong'?'5550000000003':sku;
  const state={widgets:[{widgetId:'bx/GlowAsyncProductContextWidget/1',props:{id,activeSkuId:active,name:'Ali watch fixture'}}]};
  const html='<div class="HazeProductPrice_SnowPrice__container__fixture"><span class="HazeProductPrice_SnowPrice__mainM__fixture">'+price+' ₽</span><span class="HazeProductPrice_SnowPrice__priceWithCoupon__fixture">'+(price-50)+' ₽</span></div><div class="HazeProductPrice_HazeProductPrice__customsFee__fixture">Таможенная пошлина ≈100 ₽</div>';
  return {status:200,body:'<html><head><title>Ali watch fixture</title></head><body><script id="__AER_DATA__" type="application/json">'+JSON.stringify(state)+'</script><div id="shell" class="HazeProductPrice_Skeleton__fixture"></div><script>setTimeout(()=>{document.getElementById("shell").outerHTML='+JSON.stringify(html)+'},700)</script></body></html>'};
};
const {ctx,close}=await launchLocal({extraHosts:{'aliexpress.ru':handle,'www.aliexpress.ru':handle}});
try{
 const {page,pop}=await openPopup(ctx,url);
 await pop.getByRole('button',{name:'Следить за ценой'}).click();
 await pop.getByRole('button',{name:'Открыть мониторинг'}).waitFor();
 await page.close();await pop.close();
 const opt=await ctx.newPage();await opt.goto(optionsUrl+'#monitor');
 const item=opt.locator('.watch-item');await item.getByText('Ali watch fixture').waitFor();
 await opt.locator('#watch-default-interval').selectOption('30');
 const check=()=>opt.evaluate(async key=>{const w=(await chrome.storage.local.get(key))[key];await chrome.storage.local.set({[key]:{...w,next:0}});await chrome.alarms.create('price-watch',{when:Date.now()+100});},key);
 price=1000;mode='alias';await check();
 await waitForValue(opt,async key=>{const w=(await chrome.storage.local.get(key))[key];return w?.points.some(p=>p.source==='browser'&&p.price===1000&&p.coupon===950&&p.dutyRub===100&&p.variantId==='5550000000002')&&w.next-w.checked===30*60000;},key,{timeout:65000});
 assert.ok(requests.some(r=>r.host==='www.aliexpress.ru'),JSON.stringify(requests));
 await waitForValue(opt,()=>document.querySelectorAll('.price-chart svg circle').length===3,null,{timeout:10000});
 const old=await opt.evaluate(async k=>(await chrome.storage.local.get(k))[k].points,key);
 mode='wrong';await check();
 await waitForValue(opt,async key=>(await chrome.storage.local.get(key))[key].error==='SKU_MISMATCH',key,{timeout:65000});
 assert.deepEqual(await opt.evaluate(async k=>(await chrome.storage.local.get(k))[k].points,key),old);
 mode='blocked';await check();
 await waitForValue(opt,async key=>{const d=await chrome.storage.local.get([key,'priceBlock:AliExpress']);return d[key].error==='HTTP 429'&&d['priceBlock:AliExpress']>Date.now();},key,{timeout:65000});
 const n=requests.length;await check();await opt.waitForTimeout(3000);assert.equal(requests.length,n);
 assert.ok(requests.every(r=>r.dest==='document'),JSON.stringify(requests));
 console.log('OK: Ali browser hydration, closed source, canonical alias, SKU mismatch and restriction cooldown');
}finally{await close();cleanup();}
