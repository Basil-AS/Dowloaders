// Real Chromium extension with synthetic Ozon pages; no live marketplace requests.
import assert from 'node:assert/strict';
import {assertWorkspaceCollection} from './workspace-export-assert.mjs';
import fs from 'node:fs';
import { launch, openPopup, popupUrl, cleanup, waitForValue } from './harness.mjs';
import {assertPopupSurface} from './popup-layout-assert.mjs';

const origin = 'https://www.ozon.ru';
const first = origin + '/product/phone-5987907020/';
const second = origin + '/product/gel-1870455768/';
const search = origin + '/search/?text=gel';
const attr = value => JSON.stringify(value).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
const state = (name, value) => '<div id="state-' + name + '-1-default-1" data-state="' + attr(value) + '"></div>';
const pageHtml = (url, sku, title, card, price) => '<html><body>' +
  '<script type="application/ld+json">' + JSON.stringify({'@type':'Product',sku,url,name:title,description:'Description',offers:{price,priceCurrency:'RUB'},aggregateRating:{ratingValue:'4.9',reviewCount:'15'},additionalProperty:[{name:'Type',value:['Item']}]}) + '</script>' +
  state('webProductMainWidget',{sku}) + state('webPrice',{cardPrice:card+' ₽',price:price+' ₽',lexemes:{withOzonCard:'С банками'}}) +
  state('webCurrentSeller',{sellerCell:{centerBlock:{title:{text:'Test shop'}}},rating:{title:{text:'4.9'}}}) +
  '<a href="' + second + '" target="_blank">Second card</a><a href="' + search + '" target="_blank">Search</a></body></html>';

const ctx = await launch();
try {
  await ctx.route(origin + '/**', route => {
    const u = new URL(route.request().url());
    const html = u.pathname.includes('5987907020') ? pageHtml(first,'5987907020','Phone',104245,109376)
      : u.pathname.includes('1870455768') ? pageHtml(second,'1870455768','Gel',1391,1434)
      : '<html><body>Search catalog</body></html>';
    return route.fulfill({ status:200, contentType:'text/html; charset=utf-8', body:html });
  });
  const { page, pop } = await openPopup(ctx, first);
  const detected = pop.locator('.ozon-title');
  await detected.waitFor({state:'attached'});
  assert.equal(await pop.locator('.source-kind').innerText(),'Карточка товара');
  await pop.waitForFunction(()=>document.querySelector('.market-panel > .actions[aria-label="Режим сбора"]')===null);
  assert.equal(await pop.locator('input[name="ozon-output-format"]').count(),3);
  assert.equal(await pop.locator('.market-heading').count(),0,'product route should use the in-panel segmented format control');
  assert.equal(await pop.getByRole('button',{name:'Сохранить товар'}).count(),1);
  assert.equal(await pop.locator('.commerce-card-actions-compact > button').count(),3);
  assert.equal(await pop.locator('.ozon-advanced-details').evaluate(e=>e.open),false,'product metadata and collection controls start collapsed');
  assert.equal(await pop.locator('.ozon-format-row .seg label').nth(2).evaluate(e=>getComputedStyle(e).whiteSpace),'nowrap','JSON format remains on one line');
  await pop.setViewportSize({width:360,height:560});
  await assertPopupSurface(pop,'.market-panel');
  assert.equal((await pop.locator('.ozon-title').textContent())?.trim(),'Phone');
  assert.match(await pop.locator('section[aria-label="Ozon"]').innerText(), /104\s*245/);
  await pop.locator('input[name="ozon-output-format"][value="json"]').check();
  await pop.getByRole('button',{name:'Начать запись'}).click();
  const waitCount = n => waitForValue(pop,async n => (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.products?.length === n,n,{timeout:15000});
  const waitBadge = (n, url) => waitForValue(pop,async ({n,url}) => {
    const tab = (await chrome.tabs.query({})).find(t => t.url === url);
    return !!tab && await chrome.action.getBadgeText({}) === n && await chrome.action.getBadgeText({tabId:tab.id}) === n;
  }, {n:String(n),url}, {timeout:15000});
  await waitCount(1);
  await waitBadge(1,first);
  const initialId = await pop.evaluate(async () => (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})).id);
  assert.equal(await pop.locator('.ozon-advanced-details').count(),1,'active product keeps its collapsed details and collection controls available');
  assert.equal(await pop.locator('.ozon-advanced-details').evaluate(e=>e.open),false,'active product details remain collapsed by default');
  const activeHeight = await pop.locator('.popup').evaluate(e=>e.getBoundingClientRect().height);
  assert.ok(activeHeight <= 450,`active product popup remains compact with collapsed actions available (${activeHeight}px)`);
  await pop.locator('.ozon-advanced-details > summary').click();
  assert.equal(await pop.locator('.ozon-advanced-details').evaluate(e=>e.open),true,'active product details can be opened from the recording strip');
  assert.equal(await pop.locator('.ozon-product-details').count(),1,'active recording preserves product details disclosure');
  assert.equal(await pop.locator('.ozon-collection-settings input[role="switch"]').count(),1,'active recording preserves collection settings');
  await pop.locator('.ozon-advanced-details > summary').click();
  assert.equal(await pop.locator('.ozon-session-details').count(),0,'recording details remain in the workspace while the popup shows compact controls');
  assert.equal(await pop.evaluate(async () => (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})).id), initialId);
  await waitCount(1);
  const next = ctx.waitForEvent('page');
  await page.getByText('Second card').click();
  const p2 = await next;
  await p2.waitForLoadState();
  await waitCount(2);
  await waitBadge(2,second);
  // Lazy composition is merged while recording; no second product with the same SKU.
  await p2.evaluate(() => {
    const el = document.createElement('div'); el.id = 'state-webDescription-2-default-1';
    el.setAttribute('data-state',JSON.stringify({composition:'Aqua, glycerin'})); document.body.append(el);
  });
  await waitForValue(pop,async () => (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.products?.find(p=>p.sku==='1870455768')?.composition === 'Aqua, glycerin');
  const searchTab = ctx.waitForEvent('page');
  await page.getByText('Search').click();
  const p3 = await searchTab;
  await p3.waitForLoadState();
  const duplicate = await ctx.newPage();
  const duplicate2 = await ctx.newPage();
  const alternate = origin + '/product/another-title-5987907020/?at=tracking';
  await Promise.all([duplicate.goto(alternate), duplicate2.goto(first+'?from=search')]);
  await pop.waitForTimeout(1000);
  await waitCount(2);
  await waitBadge(2,search);
  await waitBadge(2,first);
  await waitBadge(2,alternate);
  // The recorder and badge persist, but Ozon controls are never mounted on other sites.
  const outside = await openPopup(ctx, 'https://habr.com/ru/news/806591/');
  await outside.pop.getByRole('button',{name:/^(Сохранить как|Save as)/}).waitFor();
  assert.equal(await outside.pop.locator('section[aria-label="Ozon"]').count(),0);
  await waitBadge(2,'https://habr.com/ru/news/806591/');
  await outside.pop.close();
  await pop.bringToFront();
  // Stale popup stop commands must not affect the current recording.
  await pop.evaluate(async()=>{
    const before=await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'});
    if(!before?.active)throw Error('Expected active fixture');
    const reply=await chrome.runtime.sendMessage({type:'fas/ozon-stop',sessionId:'obsolete-fixture'});
    if(reply?.error!=='RECORDING_CHANGED')throw Error('Stale stop was not rejected');
    const after=await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'});
    if(!after?.active||after.id!==before.id)throw Error('Stale stop altered recording');
  });
  const dl = pop.waitForEvent('download',{timeout:15000});
  dl.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const download = await dl;
  await pop.waitForFunction(()=>document.querySelector('.market-panel [role="status"]')?.textContent?.includes('В файле: 2 товара'));
  const data = JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  assert.equal(data.products.length,2);
  assert.deepEqual(data.products.map(p=>p.sku).sort(), ['1870455768','5987907020']);
  assert.equal(data.products.find(p=>p.sku==='1870455768').composition,'Aqua, glycerin');
  const saved = await pop.evaluate(async () => (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})));
  assert.equal(saved.active,false);
  await waitBadge('',first);
  assert.equal(saved.products.length,2);
  await assertWorkspaceCollection(ctx,'ozon',data);
  // TXT is a distinct export contract for full recordings, not a Markdown
  // blob carrying a .txt extension.
  await pop.getByRole('button',{name:'Очистить запись'}).click();
  await pop.getByRole('dialog').getByRole('button',{name:'Удалить',exact:true}).click();
  await waitForValue(pop,async()=>!(await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})));
  await pop.locator('input[name="ozon-output-format"][value="txt"]').check();
  await pop.getByRole('button',{name:'Начать запись'}).click();
  await waitCount(1);
  const txtDl=pop.waitForEvent('download',{timeout:15000});
  txtDl.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const txtDownload=await txtDl,txt=fs.readFileSync(await txtDownload.path(),'utf8');
  assert.ok(txtDownload.suggestedFilename().endsWith('.txt'));
  assert.match(txt,/Phone/);
  assert.doesNotMatch(txt,/^#{1,6}\s|^~~~json$/m);
  await pop.waitForFunction(()=>document.querySelector('.market-panel [role="status"]')?.textContent?.includes('В файле: 1 товар'));
  // A non-product page stays non-product even after opening the popup.
  const other = await ctx.newPage();
  await other.goto(popupUrl);
  const id = await other.evaluate(async url => (await chrome.tabs.query({})).find(t=>t.url===url).id,search);
  await other.goto(popupUrl + '?tabId=' + id);
  await other.getByText('Выдача Ozon', {exact:false}).waitFor();
  assert.equal(await other.getByRole('button',{name:'Копировать',exact:true}).count(),0);
  const after = await openPopup(ctx, 'https://habr.com/ru/news/806591/');
  await after.pop.getByRole('button',{name:/^(Сохранить как|Save as)/}).waitFor();
  assert.equal(await after.pop.locator('section[aria-label="Ozon"]').count(),0);
  // Cancellation and Escape leave the queue untouched.
  await pop.getByRole('button',{name:'Очистить запись'}).click();
  const confirm=pop.getByRole('dialog');
  await confirm.waitFor();
  await confirm.getByRole('button',{name:'Отмена'}).click();
  assert.ok((await pop.evaluate(async()=>(await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))))?.products.length);
  await pop.getByRole('button',{name:'Очистить запись'}).click();
  await pop.keyboard.press('Escape');
  await confirm.waitFor({state:'hidden'});
  await pop.getByRole('button',{name:'Очистить запись'}).click();
  await confirm.getByRole('button',{name:'Удалить',exact:true}).click();
  await waitForValue(pop,async()=>!(await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})));
  console.log('✓ contextual Ozon panel, Ozon preview, multi-tab capture, lazy enrichment, SKU dedup, non-product skip, stop/export, live action badge and persistence');
} finally { await ctx.close(); cleanup(); }
