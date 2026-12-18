// Real packaged extension, three independent content-script jobs, no live websites.
import assert from 'node:assert/strict';
import {launch,openPopup,optionsUrl,cleanup, waitForValue } from './harness.mjs';
const ctx=await launch();
const ozon='https://www.ozon.ru';
const ali='https://aliexpress.ru';
const chat='https://chatgpt.com/c/87654321';
const ozId='3101', aliId='5550000000001';
const ozProduct=ozon+'/product/item-'+ozId+'/';
const aliProduct=ali+'/item/'+aliId+'.html';
const ozSearch=ozon+'/search/?text=fixture';
const aliSearch=ali+'/wholesale?SearchText=fixture';
const gate=()=>{let release;const promise=new Promise(resolve=>{release=resolve;});return {promise,release};};
const o=gate(),a=gate(),c=gate();
const html=(r,body)=>r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<html><body>'+body+'</body></html>'});
const json=(r,body)=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
try{
  await ctx.route(ozon+'/**',async r=>{
    if(new URL(r.request().url()).pathname.startsWith('/product/')){
      await o.promise;
      return html(r,'<script type="application/ld+json">'+JSON.stringify({'@type':'Product',sku:ozId,name:'Parallel Ozon',offers:{price:150,priceCurrency:'RUB'}})+'</script>');
    }
    return html(r,'<div data-widget="searchResultsV2"><article class="tile-root"><a href="'+ozProduct+'">Parallel Ozon</a></article></div>');
  });
  await ctx.route(ali+'/**',async r=>{
    if(new URL(r.request().url()).pathname.startsWith('/item/')){
      await a.promise;
      return html(r,'<script id="__AER_DATA__" type="application/json">'+JSON.stringify({widgets:[{widgetId:'bx/GlowAsyncProductContextWidget/1',props:{id:aliId,name:'Parallel Ali'}}]})+'</script><div class="HazeProductPrice_SnowPrice__container__fixture"><span class="HazeProductPrice_SnowPrice__mainM__fixture">1 200 ₽</span></div><div class="HazeProductCharacteristics_ProductCharacteristicsItem__item__fixture"><div class="HazeProductCharacteristics_ProductCharacteristicsItem__nameContainer__fixture"><span class="HazeProductCharacteristics_ProductCharacteristicsItem__name__fixture">Вес, г</span></div><div>750</div></div><div class="SnowProductContent_SnowProductContent__content__fixture">Fixture description</div>');
    }
    return html(r,'<div class="SnowSearchProductFeed_List__grid__fixture"><a href="'+aliProduct+'"><div>1 200 ₽</div><h2>Parallel Ali</h2></a></div>');
  });
  await ctx.route('https://chatgpt.com/**',async r=>{
    if(new URL(r.request().url()).pathname.startsWith('/backend-api/conversations/')){
      await c.promise;
      return json(r,{conversation_id:'87654321',messages:[{id:'m1',author:{role:'user'},recipient:'all',content:{content_type:'text',parts:['Parallel chat']}}],page_info:{has_previous_page:false}});
    }
    return html(r,'<main><div data-message-author-role="user" data-message-id="m1">Parallel chat</div></main>');
  });
  const oz=await openPopup(ctx,ozSearch), al=await openPopup(ctx,aliSearch), ch=await openPopup(ctx,chat);
  await oz.pop.locator('#ozon-collect-listings').check();
  await al.pop.locator('#ali-listing').check();
  const chId=await ch.pop.evaluate(url=>chrome.tabs.query({}).then(t=>t.find(x=>x.url===url).id),chat);
  const dl=ch.page.waitForEvent('download',{timeout:30000});dl.catch(()=>{});
  await Promise.all([
    oz.pop.getByRole('button',{name:'Начать запись'}).click(),
    al.pop.getByRole('button',{name:'Начать запись'}).click(),
    ch.pop.getByRole('button',{name:/^(Сохранить как|Save as)/}).click(),
  ]);
  await waitForValue(ch.pop,async({ozId,aliId,chId})=>{
    const w=await chrome.runtime.sendMessage({type:'fas/work'});
    return w?.marketplace.some(x=>x.site==='Ozon'&&x.item===ozId)&&
      w.marketplace.some(x=>x.site==='AliExpress'&&x.item===aliId)&&
      w.tabs.some(x=>x.tabId===chId&&x.phase.kind==='run'&&x.phase.site==='ChatGPT');
  },{ozId,aliId,chId},{timeout:8000});
  const tasksPage=await ctx.newPage();await tasksPage.goto(optionsUrl+'#tasks');
  await tasksPage.locator('.active-work').waitFor({timeout:4000});
  // Active task details intentionally start collapsed. Verify the compact
  // summaries and use their actual controls before inspecting individual IDs.
  for(const [market,id] of [['Ozon',ozId],['AliExpress',aliId]]){
    const row=tasksPage.locator('.active-work .work-row').filter({has:tasksPage.getByText(market,{exact:true})});
    const details=row.locator('details.work-details');
    await details.locator('summary').waitFor({timeout:8000});
    assert.equal(await details.getAttribute('open'),null,'task details start collapsed');
    await details.locator('summary').click();
    await details.getByText('#'+id,{exact:false}).waitFor({timeout:4000});
  }
  const badge=await ch.pop.evaluate(tabId=>chrome.action.getBadgeText({tabId}),chId);
  assert.equal(badge,'…');
  o.release();a.release();
  await waitForValue(oz.pop,async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.products.length===1,null,{timeout:6000});
  await waitForValue(al.pop,async()=> (await globalThis.__fasReadRecording('aliSession'))?.products.some(p=>p.source==='product'),null,{timeout:6000});
  await tasksPage.getByRole('button',{name:'Остановить Ozon',exact:true}).click();
  await waitForValue(oz.pop,async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.active===false,null,{timeout:6000});
  assert.equal(await ch.pop.evaluate(tabId=>chrome.action.getBadgeText({tabId}),chId),badge,'Ozon stop must not clear ChatGPT badge');
  assert.equal(await al.pop.evaluate(async()=> (await globalThis.__fasReadRecording('aliSession')).active),true);
  assert.equal(await oz.pop.evaluate(async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})).products.length),1,'Global stop preserves saved data');
  const diagnosticsPage=await ctx.newPage();await diagnosticsPage.goto(optionsUrl+'#diagnostics');
  await diagnosticsPage.getByLabel('Сайт',{exact:true}).selectOption('Ozon');
  await diagnosticsPage.getByLabel('Уровень',{exact:true}).selectOption('success');
  await diagnosticsPage.locator('.debug-event').filter({hasText:'Остановить'}).first().waitFor({timeout:8000});
  assert.equal(await diagnosticsPage.locator('.debug-event').filter({hasText:'AliExpress'}).count(),0);
  await tasksPage.goto(optionsUrl+'#collections');
  await tasksPage.getByRole('button',{name:'Очистить Ozon',exact:true}).waitFor({timeout:8000});
  await tasksPage.getByRole('button',{name:'Очистить Ozon',exact:true}).click();
  await tasksPage.getByRole('dialog').getByRole('button',{name:'Удалить',exact:true}).click();
  await waitForValue(tasksPage,async()=>!(await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})));
  assert.equal(await al.pop.evaluate(async()=> (await globalThis.__fasReadRecording('aliSession')).active),true);
  // Close the initiating popup before the chat finishes.
  await ch.pop.close();
  c.release();
  await dl;
  await waitForValue(al.pop,async()=> (await chrome.storage.local.get('history')).history?.some(e=>e.url==='https://chatgpt.com/c/87654321'),null,{timeout:10000});
  console.log('OK: three concurrent real content jobs, active product IDs, isolated badge, independent recording stop and history after popup closure');
}finally{o.release();a.release();c.release();await ctx.close();cleanup();}
