// Real installed Chromium extension, entirely synthetic marketplace data.
import assert from 'node:assert/strict';
import {launch,openPopup,cleanup,waitForValue} from './harness.mjs';
const origin='https://www.ozon.ru',first=origin+'/search/?text=first',second=origin+'/category/sample-1234/',third=origin+'/search/?text=third';
const ids=['5101','5102','5103','5104','5105','5106','5107','5108','5109'];
const product=id=>origin+'/product/example-'+id+'/';
const tile=id=>'<article class="tile-root"><a href="'+product(id)+'">Example '+id+'</a></article>';
const listing=rows=>'<html><body><main><div data-widget="searchResultsV2">'+rows.map(tile).join('')+'<aside data-widget="recommendation">'+tile('9999')+'</aside></div></main></body></html>';
const state=(name,obj)=>'<div id="state-'+name+'-1-default-1" data-state="'+JSON.stringify(obj).replace(/&/g,'&amp;').replace(/"/g,'&quot;')+'"></div>';
const detail=id=>'<html><body><script type="application/ld+json">'+JSON.stringify({'@type':'Product',sku:id,url:product(id),name:'Example '+id,description:'Sample description',offers:{price:150,priceCurrency:'RUB'}})+'</script>'+state('webProductMainWidget',{sku:id})+state('webPrice',{price:'150 ₽'})+state('paginator',{layoutContainer:'pdpPage2column',nextPage:new URL(product(id)).pathname+'?layout_container=pdpPage2column'})+'</body></html>';
const ctx=await launch();
let release,firstWave=true,active=0,peak=0,navigations=0,markFour;
const held=new Promise(resolve=>{release=resolve;});
const four=new Promise(resolve=>{markFour=resolve;});
const seen=[];
try{
  await ctx.route(origin+'/**',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.startsWith('/product/')){
      const id=url.pathname.match(/-(\d+)\/?$/)?.[1];
      if(route.request().isNavigationRequest())navigations++;
      seen.push(id);
      const hold=firstWave;
      if(hold){active++;peak=Math.max(peak,active);if(active===4)markFour();}
      try{
        if(hold)await held;
        await route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:detail(id)});
      }catch{/* Navigation may cancel the original document's fetch. */}
      finally{if(hold)active--;}
      return;
    }
    const rows=url.pathname.startsWith('/category/')?ids.slice(5,7):url.searchParams.get('text')==='third'?ids.slice(7):ids.slice(0,5);
    await route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:listing(rows)});
  });
  const {pop,page}=await openPopup(ctx,first);
  await pop.evaluate(async()=>{
    const old=(await chrome.storage.sync.get('settings')).settings??{};
    await chrome.storage.sync.set({settings:{...old,lang:'ru',format:'json',ozon:{queueLimit:10000,batchSize:256,listingConcurrency:4,requestIntervalMs:1200,failureLimit:3}}});
  });
  await pop.reload();
  await pop.getByText('Выдача Ozon',{exact:false}).waitFor();
  await pop.locator('#ozon-collect-listings').check();
  await pop.getByRole('button',{name:'Начать запись',exact:true}).click();
  await waitForValue(pop,async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.listingQueue?.length===5);
  const old=await pop.evaluate(async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})));
  let timer;
  try{await Promise.race([four,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Four concurrent reads did not overlap')),10000);})]);}
  finally{clearTimeout(timer);}
  assert.equal(peak,4);
  // Change catalogs with four requests still outstanding.
  firstWave=false;
  await page.goto(second,{waitUntil:'domcontentloaded'});
  release();
  await waitForValue(pop,async expected=>{
    const s=(await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}));
    return s?.id===expected&&new Set([...s.products.map(p=>p.sku),...s.listingQueue.map(j=>j.sku)]).size===7;
  },old.id,{timeout:25000});
  const another=await ctx.newPage();await another.goto(third);
  const anotherId=await pop.evaluate(async url=>(await chrome.tabs.query({})).find(t=>t.url===url)?.id,third);
  const added=await pop.evaluate(tabId=>chrome.runtime.sendMessage({type:'fas/ozon-listing-rescan',tabId}),anotherId);
  assert.ok(!added.error,added.error);
  await waitForValue(pop,async count=>{
    const s=(await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}));
    return s?.products?.length===count&&s.listingQueue?.length===0;
  },ids.length,{timeout:60000});
  const final=await pop.evaluate(async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})));
  assert.equal(final.id,old.id);
  assert.deepEqual(final.products.map(p=>p.sku).sort(),[...ids].sort());
  assert.deepEqual(final.listingFailedSkus,[]);
  for(const p of final.products){
    const expected=ids.indexOf(p.sku)<5?first:ids.indexOf(p.sku)<7?second:third;
    assert.equal(p.captureSource.listingUrl,expected);
    assert.equal(p.detailSource,'html');
    assert.equal(p.detailsStatus,'deferred');
  }
  assert.equal(navigations,0,'primary capture must not open product helper tabs');
  assert.ok(!seen.includes('9999'));
  console.log('Ozon: four overlapping requests, interrupted navigation retained, explicit new listing append, no helper tabs');
}finally{release();await ctx.close();cleanup();}
