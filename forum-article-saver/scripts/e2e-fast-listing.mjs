// Installed extension: fast capture must never make product-detail requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {launch,openPopup,cleanup,waitForValue,optionsUrl} from './harness.mjs';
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
  // A format chosen on an article is normalized by marketplace panels.
  await pop.evaluate(async()=>chrome.storage.sync.set({settings:{format:'txt',lang:'ru'}}));
  await pop.reload();
  const format=pop.locator('#ozon-format');
  await format.waitFor();
  assert.equal(await format.inputValue(),'md');
  await pop.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__analysisPrompt=text;}}});});
  await pop.locator('.market-prompt-details > summary').click();
  const promptButton=pop.getByRole('button',{name:'Копировать промпт для ИИ'});
  await promptButton.click();
  await waitForValue(pop,()=>typeof window.__analysisPrompt==='string');
  const markdownPrompt=await pop.evaluate(()=>window.__analysisPrompt);
  assert.ok(markdownPrompt.startsWith('Разбери приложенный Markdown.'));
  assert.doesNotMatch(markdownPrompt,/архив|products\[\]|JSON-пути/i);
  await format.selectOption('json');
  await pop.evaluate(()=>{window.__analysisPrompt=null;});
  await promptButton.click();
  await waitForValue(pop,()=>typeof window.__analysisPrompt==='string');
  const jsonPrompt=await pop.evaluate(()=>window.__analysisPrompt);
  assert.ok(jsonPrompt.startsWith('Разбери приложенный JSON.'));
  assert.match(jsonPrompt,/ожидаемое количество.*фактически прочитанное/);
  assert.match(jsonPrompt,/Сразу после сверки.*выбери лучший/);
  assert.ok(jsonPrompt.length<1400);
  assert.doesNotMatch(jsonPrompt,/архив/i);
  // Quick copy works without an existing collection and excludes recommendations.
  await pop.evaluate(()=>{window.__analysisPrompt=null;});
  await pop.getByRole('button',{name:'Копировать текущую выдачу'}).click();
  await waitForValue(pop,()=>typeof window.__analysisPrompt==='string');
  assert.equal(await pop.evaluate(()=>window.__analysisPrompt),'Example 123456789 — 900 ₽');
  assert.equal(detailRequests,0);
  await pop.getByRole('combobox',{name:'Режим сбора'}).selectOption('fast');
  await pop.getByRole('button',{name:'Начать быстрый сбор'}).click();
  const key='fastListing:ozon';
  await waitForValue(pop,async key=>(await globalThis.__fasReadRecording(key))?.rows?.length===1,key,{timeout:15000});
  await page.evaluate(()=>document.querySelector('#results').insertAdjacentHTML('beforeend','<div class="tile-root"><a href="/product/example-123456791/"><span class="tsBody500Medium">Second example</span></a><span class="tsHeadline500Medium">999 ₽</span></div>'));
  await waitForValue(pop,async key=>(await globalThis.__fasReadRecording(key))?.rows?.length===2,key,{timeout:15000});
  await pop.getByRole('button',{name:'Пауза',exact:true}).click();
  await waitForValue(pop,async key=>(await globalThis.__fasReadRecording(key))?.paused,key);
  const full=await pop.evaluate(()=>chrome.runtime.sendMessage({type:'fas/ozon-start',enabled:true}));
  assert.match(full.error,/STOP_LISTING_ONLY/);
  await pop.getByRole('button',{name:'Продолжить',exact:true}).click();
  await waitForValue(pop,async key=>!(await globalThis.__fasReadRecording(key))?.paused,key);
  const previous=await pop.evaluate(async key=>(await globalThis.__fasReadRecording(key)).id,key);
  await page.goto(origin+'/search/?text=another');
  await pop.reload();
  await pop.getByRole('button',{name:'Добавить эту выдачу к записи'}).click();
  await waitForValue(pop,async key=>(await globalThis.__fasReadRecording(key))?.rows?.length===3,key,{timeout:15000});
  assert.equal(await pop.evaluate(async key=>(await globalThis.__fasReadRecording(key)).id,key),previous);
  const download=pop.waitForEvent('download',{timeout:15000});download.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const data=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));
  assert.equal(detailRequests,0);
  assert.equal(data.collection.mode,'listing_only');
  assert.equal(data.collection.detailsRequested,0);
  assert.deepEqual(data.products.map(p=>p.sku),['123456789','123456791','123456792']);
  assert.ok(data.products.every(p=>p.price===null&&p.source==='listing'));
  // Confirm the authoritative stop and wait for the real stopped controls.
  // Reopening the popup must retain the saved listing as its default mode.
  await waitForValue(pop,async key=>{const value=await globalThis.__fasReadRecording(key);return value?.active===false&&value.rows?.length===3;},key);
  await pop.getByText('Сохранено товаров:',{exact:false}).waitFor();
  await pop.reload();
  await pop.getByText('Сохранено товаров:',{exact:false}).waitFor();
  await format.selectOption('md');
  await waitForValue(pop,async()=> (await chrome.storage.sync.get('settings')).settings?.format==='md');
  await pop.getByRole('button',{name:'Скачать собранное'}).click();
  const link=pop.locator('.fast-listing-panel a[download]');
  try{await link.waitFor({timeout:15000});}catch(error){
    console.error('Listing export fixture state:',await pop.locator('.fast-listing-panel').count()?await pop.locator('.fast-listing-panel').innerText():'PANEL_UNMOUNTED');
    throw error;
  }
  assert.match(await link.getAttribute('download'),/\.md$/);
  const markdownDownload=pop.waitForEvent('download',{timeout:15000});markdownDownload.catch(()=>{});
  await link.click();
  const markdown=fs.readFileSync(await (await markdownDownload).path(),'utf8');
  assert.match(markdown,/Собрано: 3/);
  const items=[...markdown.matchAll(/~~~json\n([\s\S]*?)\n~~~/g)].map(m=>JSON.parse(m[1]));
  assert.deepEqual(items,data.products);
  assert.equal(detailRequests,0);
  // A stopped collection must be exportable without any source tab.
  await pop.close();await page.close();
  const workspace=await ctx.newPage();await workspace.goto(optionsUrl+'#collections');
  const panel=workspace.locator('.collection-exports');
  await panel.getByRole('combobox',{name:'Коллекция'}).selectOption('fast:ozon');
  await panel.getByRole('button',{name:'Подготовить JSON',exact:true}).click();
  const workspaceLink=panel.locator('a[download]');
  await workspaceLink.waitFor({timeout:15000});
  const saving=workspace.waitForEvent('download',{timeout:15000});saving.catch(()=>{});
  await workspaceLink.click();
  const again=JSON.parse(fs.readFileSync(await (await saving).path(),'utf8'));
  assert.deepEqual(again.products,data.products);
  assert.equal(again.collection.mode,'listing_only');
  assert.equal(detailRequests,0);
  await panel.getByRole('button',{name:'Подготовить MD',exact:true}).click();
  await workspaceLink.waitFor({timeout:15000});
  assert.match(await workspaceLink.getAttribute('download'),/\.md$/);
  await workspace.close();
  console.log('Fast listing: primary scope, scroll, pause/resume, mode lock, no detail requests, paged JSON/Markdown and source-independent workspace export');
}finally{await ctx.close();cleanup();}

