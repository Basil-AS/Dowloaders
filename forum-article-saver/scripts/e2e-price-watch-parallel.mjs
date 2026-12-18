// Packaged extension: all three marketplaces due at once, user recording
// and manual price capture concurrently. Synthetic public DOM only.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchLocal,openPopup,optionsUrl,cleanup,waitForValue} from './harness.mjs';
const oz='https://www.ozon.ru/product/watch-123456/',record='https://www.ozon.ru/product/record-123457/';
const ali='https://aliexpress.ru/item/5550000000001.html?sku_id=5550000000002';
const wb='https://www.wildberries.ru/catalog/500000101/detail.aspx';
const keys=['priceWatch:ozon:123456','priceWatch:ali:5550000000001:5550000000002','priceWatch:wb:500000101'];
let values=[1000,2000,3000],monitoring=false,blocked=false,opt;
const requests=[];
const html=body=>({status:200,headers:{'cache-control':'no-store'},body:'<!doctype html><html><head><title>Fixture</title></head><body>'+body+'</body></html>'});
const ozCard=(id,price)=>'<script type="application/ld+json">'+JSON.stringify({'@type':'Product',sku:id,name:'Ozon '+id,offers:{price,priceCurrency:'RUB'}})+'</script>';
const aliCard=price=>'<script id="__AER_DATA__" type="application/json">'+JSON.stringify({widgets:[{widgetId:'bx/GlowAsyncProductContextWidget/1',props:{id:'5550000000001',activeSkuId:'5550000000002',name:'Ali fixture'}}]})+'</script><div class="HazeProductPrice_SnowPrice__container__x"><span class="HazeProductPrice_SnowPrice__mainM__x">'+price+' ₽</span></div>';
const wbCard=price=>'<div class="product-page" data-testid="500000101"><h2 class="productTitle--x">WB fixture</h2><span data-testid="product-price-final">'+price+' ₽</span><span data-testid="cardId">500000101</span></div>';
const delayed=(body,ms)=>html('<div id="shell">Loading</div><script>setTimeout(()=>{document.getElementById("shell").outerHTML='+JSON.stringify(body).replaceAll('<','\\u003c')+'},'+ms+')</script>');
const aliHandler=({url:u})=>{if(u.pathname==='/favicon.ico')return {status:204,body:''};requests.push('ali');return html(aliCard(values[1]));};
const {ctx,close}=await launchLocal({extraHosts:{
 'www.ozon.ru':({url:u})=>{if(u.pathname==='/favicon.ico')return {status:204,body:''};if(u.pathname.includes('123457'))return html(ozCard('123457',777));requests.push('ozon');if(blocked)return {status:429,body:'<html><title>429 Too many requests</title><body>Too many requests</body></html>'};return monitoring?delayed(ozCard('123456',values[0]),4500):html(ozCard('123456',values[0]));},
 'aliexpress.ru':aliHandler,'www.aliexpress.ru':aliHandler,
 'www.wildberries.ru':({url:u})=>{if(u.pathname==='/favicon.ico')return {status:204,body:''};requests.push('wb');return monitoring?html(wbCard(values[2]+1000)+'<script>setTimeout(()=>{document.querySelector(\'[data-testid="product-price-final"]\').textContent='+JSON.stringify(values[2]+' ₽')+'},1200)</script>'):html(wbCard(values[2]));},
 'www.cbr.ru':()=>({status:503,body:'Unavailable'}),'www.cbr-xml-daily.ru':()=>({status:503,body:'Unavailable'})
}});
try{
 const original=[];
 for(const url of [oz,ali,wb]){
   const pair=await openPopup(ctx,url);
   if(url===oz){await pair.pop.locator('.ozon-advanced-details > summary').click();await pair.pop.locator('.ozon-product-details > summary').click();}
   await pair.pop.getByRole('button',{name:'Следить за ценой'}).click();
   await pair.pop.getByRole('button',{name:'Открыть мониторинг'}).waitFor();
   original.push(pair);
 }
 await original[0].pop.close();await original[0].page.close();
 await original[2].pop.close();await original[2].page.close();
 const rec=await openPopup(ctx,record);
 await rec.pop.getByRole('button',{name:'Начать запись'}).click();
 await waitForValue(rec.pop,async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.products.some(p=>p.sku==='123457'));
 opt=await ctx.newPage();await opt.goto(optionsUrl+'#monitor');
 const due=()=>opt.evaluate(async keys=>{
   for(const k of keys)await globalThis.__fasPatchWatch(k,{next:0});await chrome.alarms.create('price-watch',{when:Date.now()+100});
 },keys);
 monitoring=true;values=[900,1900,2900];await due();
 await waitForValue(opt,async key=>!!(await globalThis.__fasWatchState(key))[key].checkingAt,keys[0],{timeout:10000});
 // Save from the user's existing Ali card during a different marketplace's check.
 await original[1].page.evaluate(()=>{document.querySelector('[class*="SnowPrice__mainM"]').textContent='1950 ₽';});
 await original[1].pop.getByRole('button',{name:'Сохранить цену из вкладки'}).click();
 await waitForValue(opt,async key=>(await globalThis.__fasWatchState(key))[key].points.some(p=>p.source==='page'&&p.price===1950),keys[1],{timeout:10000});
 const ready=async prices=>waitForValue(opt,async({keys,prices})=>{
   const d=await globalThis.__fasWatchState(keys);
   return keys.every((k,i)=>d[k]?.points.some(p=>p.source==='browser'&&p.price===prices[i])&&!d[k].checkingAt);
 },{keys,prices},{timeout:85000});
 await ready(values);
 const state=await opt.evaluate(async keys=>({...await globalThis.__fasWatchState(keys),ozonSession:await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})}),keys);
 assert.deepEqual(state.ozonSession.products.map(p=>p.sku),['123457'],'Hidden monitoring card must never enter recording');
 assert.equal(state[keys[1]].points.length,3,'Manual and automatic snapshots both saved');
 assert.ok(!state[keys[2]].points.some(p=>p.source==='browser'&&p.price===3900),'WB must not persist intermediate hydrated price');
 assert.equal(await original[1].page.url(),ali);
 assert.equal(await rec.page.url(),record);
 await opt.locator('.watch-item').nth(2).waitFor();
 await waitForValue(opt,()=>[...document.querySelectorAll('.watch-item')].every(x=>x.querySelectorAll('svg.price-plot circle').length>=3),null,{timeout:10000});
 // Filtering only changes the view; full export retains all three watches.
 const search=opt.getByRole('searchbox',{name:'Поиск товаров'});
 const marketFilter=opt.getByRole('combobox',{name:'Площадка',exact:true});
 await search.fill('500000101');
 await waitForValue(opt,()=>document.querySelectorAll('.watch-item').length===1&&document.querySelector('.watch-item')?.textContent.includes('Wildberries'));
 const allDownload=opt.waitForEvent('download');allDownload.catch(()=>{});
 await opt.locator('.watch-export-all').getByRole('button',{name:'JSON',exact:true}).click();
 const report=JSON.parse(await readFile(await (await allDownload).path(),'utf8'));
 assert.deepEqual(report.items.map(w=>w.id).sort(),keys.map(k=>k.slice('priceWatch:'.length)).sort());
 await search.fill('');
 await marketFilter.selectOption('AliExpress');
 await waitForValue(opt,()=>document.querySelectorAll('.watch-item').length===1&&document.querySelector('.watch-item')?.textContent.includes('AliExpress'));
 await search.fill('no such fixture');
 await opt.getByText('Ничего не найдено',{exact:true}).waitFor();
 await opt.getByRole('button',{name:'Сбросить фильтры'}).click();
 await waitForValue(opt,()=>document.querySelectorAll('.watch-item').length===3);
 // A blocked Ozon must not affect the other markets.
 blocked=true;values=[800,1800,2800];await due();
 await waitForValue(opt,async keys=>{
   const d=await globalThis.__fasWatchState([...keys,'priceBlock:Ozon','priceBlock:AliExpress','priceBlock:Wildberries']);
   return d[keys[0]]?.error==='HTTP 429'&&d['priceBlock:Ozon']>Date.now()&&d[keys[1]]?.points.some(p=>p.price===1800)&&d[keys[2]]?.points.some(p=>p.price===2800)&&!d['priceBlock:AliExpress']&&!d['priceBlock:Wildberries'];
 },keys,{timeout:85000});
 await opt.getByRole('combobox',{name:'Состояние проверок'}).selectOption('errors');
 await waitForValue(opt,()=>document.querySelectorAll('.watch-item').length===1&&document.querySelector('.watch-item')?.textContent.includes('Ozon'));
 const diag=await ctx.newPage();
 await diag.setViewportSize({width:1236,height:797});
 await diag.goto(optionsUrl+'#diagnostics');
 await diag.locator('#diagnostics .debug-events').waitFor();
 const layout=await diag.evaluate(()=>({width:document.querySelector('#diagnostics').getBoundingClientRect().width,viewport:innerWidth,client:document.documentElement.clientWidth,overflow:document.documentElement.scrollWidth}));
 assert.equal(layout.viewport,1236,'Browser must actually use requested viewport');
 assert.ok(layout.width>=950&&layout.overflow<=layout.client+1,JSON.stringify(layout));
 console.log('OK: three-market monitoring, manual snapshot, recording isolation, all chart series, independent HTTP 429 and full-width diagnostics');
}catch(error){
 console.error('Three-market fixtures:',requests);
 // Synthetic fixture state only. Identify the failed provider without
 // dumping storage, browser URLs, credentials, or unrelated records.
 if(opt)try{
   const summary=await opt.evaluate(async keys=>{
     const state=await globalThis.__fasWatchState(keys);
     return keys.map(k=>({market:k.split(':')[1],present:!!state[k],checking:!!state[k]?.checkingAt,
       error:state[k]?.error,failures:state[k]?.failures,points:state[k]?.points.map(p=>({source:p.source,price:p.price}))}));
   },keys);
   console.error('Synthetic monitoring state:',JSON.stringify(summary));
 }catch{console.error('Synthetic monitoring state unavailable');}
 throw error;
}
finally{await close();cleanup();}
