// Real Chromium MV3 extension with synthetic Ozon listing pages; no marketplace traffic.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, openPopup, cleanup, waitForValue } from './harness.mjs';

const origin = 'https://www.ozon.ru';
const search = origin + '/search/?text=iron&tracking=remove-me';
const product = id => origin + '/product/iron-' + id + '/';
const attr = value => JSON.stringify(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g,'&lt;');
const state = (name, value) => '<div id="state-' + name + '-1-default-1" data-state="' + attr(value) + '"></div>';
const detail = id => `<html><body>
  <div data-widget="breadCrumbs"><ol>
    <li><a href="/category/bytovaya-tehnika-10500/">Бытовая техника</a></li>
    <li><a href="/category/utyugi-10680/">Утюги</a></li>
    <li><a href="/category/utyugi-10680/redmond-26303355/">REDMOND</a></li>
  </ol></div>
  <script type="application/ld+json">${JSON.stringify({'@type':'Product',sku:id,url:product(id),name:'Iron '+id,description:'Iron description',aggregateRating:{ratingValue:'4.9',reviewCount:'21'},offers:{price:150,priceCurrency:'RUB'}})}</script>
  ${state('webProductMainWidget',{sku:id})}
  ${state('webPrice',{price:'150 ₽',cardPrice:'120 ₽',lexemes:{withOzonCard:'С банками'}})}
  ${state('webCurrentSeller',{sellerCell:{centerBlock:{title:{text:'Test shop'}}},rating:{title:{text:'4.8'}}})}
  </body></html>`;
const results = `<html><body>
  <nav><a href="${product('9000')}">site suggestions</a></nav>
  <aside data-widget="recommendations"><a href="${product('9001')}">recommendations</a></aside>
  <div data-widget="searchResultsV2">
    <article class="tile-root"><a href="${product('3101')}?from=search">first</a><a href="${product('3101')}">duplicate</a></article>
    <aside data-widget="recommendations"><a href="${product('9002')}">inline recommendations</a></aside>
    <article class="tile-root"><a href="${product('3102')}">second</a></article>
  </div></body></html>`;

const ctx = await launch();
const fetched = [];let activeRequests=0,peakRequests=0;const starts=[];
// Hold the third response until the pause has been durably acknowledged.
let markThirdStarted, releaseThird;
const thirdStarted = new Promise(resolve => { markThirdStarted = resolve; });
const thirdResponse = new Promise(resolve => { releaseThird = resolve; });
try {
  await ctx.route(origin + '/**', async route => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith('/product/')) {
      const match = u.pathname.match(/-(\d+)\/?$/);
      const id = match?.[1] ?? '';
      fetched.push(id);starts.push(Date.now());activeRequests++;peakRequests=Math.max(peakRequests,activeRequests);
      try{
        if(id==='3103'){markThirdStarted();await thirdResponse;}
        else if(['3101','3102'].includes(id))await new Promise(r=>setTimeout(r,3500));
        return await route.fulfill({ status:200, contentType:'text/html; charset=utf-8', body:detail(id) });
      }finally{activeRequests--;}
    }
    return route.fulfill({ status:200, contentType:'text/html; charset=utf-8', body:results });
  });
  const { page, pop } = await openPopup(ctx, search);
  await pop.getByText('Выдача Ozon', {exact:false}).waitFor();
  await pop.locator('#ozon-collect-listings').check();
  await pop.locator('#ozon-format').selectOption('json');
  await pop.getByRole('button', {name:'Начать запись'}).click();
  const readSession = () => pop.evaluate(async () => (await chrome.storage.local.get('ozonSession')).ozonSession);
  const waitForProducts = async (count, timeout = 30000) => {
    const end = Date.now() + timeout;
    let snapshot;
    while (Date.now() < end) {
      snapshot = await readSession();
      if (snapshot?.products?.length === count) return snapshot;
      await pop.waitForTimeout(350);
    }
    throw new Error('Listing did not reach ' + count + ': ' + JSON.stringify({
      active:snapshot?.active, enabled:snapshot?.listingEnabled, stats:snapshot?.listingStats,
      error:snapshot?.lastError, skus:snapshot?.products?.map(p=>p.sku), fetched,
    }));
  };
  let s = await waitForProducts(2);
  assert.equal(peakRequests,2,'two Ozon detail requests should overlap');
  assert.ok(starts[1]-starts[0]>=1500,'provider-wide pacing must remain in effect');
  assert.deepEqual(s.products.map(p => p.sku).sort(), ['3101','3102']);
  assert.deepEqual(s.products[0].categoryPath,['Бытовая техника','Утюги','REDMOND']);
  assert.equal(s.products[0].breadcrumbs[2].kind,'filter');
  assert.equal(s.products[0].captureSource.kind,'listing');
  assert.equal(s.products[0].captureSource.listingType,'search');
  assert.ok(!s.products[0].captureSource.listingUrl.includes('tracking='));
  assert.ok(!fetched.includes('9000') && !fetched.includes('9001') && !fetched.includes('9002'));
  assert.equal(await pop.evaluate(() => chrome.action.getBadgeText({})), '2');

  // An empty queue stays idle across periodic scans and manual rescans.
  await pop.getByRole('button',{name:'Повторно проверить страницу'}).click();
  await pop.waitForTimeout(3600);
  assert.equal((await readSession()).listingStats.phase,'waiting');
  assert.equal(fetched.length,2);
  assert.deepEqual((await readSession()).listingQueue,[],'completed work must be removed from durable queue');
  await pop.getByText('Очередь пуста',{exact:false}).waitFor({timeout:5000});
  await page.evaluate(url => {
    history.replaceState({},'',location.pathname+location.search+'&tracking2=changed');
    const el = document.createElement('article');
    el.className = 'tile-root';
    const a = document.createElement('a'); a.href = url; a.textContent = 'third';
    el.append(a);
    document.querySelector('[data-widget="searchResultsV2"]').append(el);
  }, product('3103'));
  await waitForValue(pop,async()=> (await chrome.storage.local.get('ozonSession')).ozonSession?.listingQueue?.some(t=>t.sku==='3103'));
  let requestTimer;
  try {
    await Promise.race([thirdStarted,new Promise((_,reject)=>{requestTimer=setTimeout(()=>reject(new Error('Third detail request did not start')),10000);})]);
  } finally {clearTimeout(requestTimer);}
  assert.ok(activeRequests>0,'pause must interrupt an in-flight detail request');
  await pop.getByRole('button',{name:'Пауза',exact:true}).click();
  await waitForValue(pop,async()=> (await chrome.storage.local.get('ozonSession')).ozonSession?.paused===true);
  releaseThird();
  await pop.waitForTimeout(4000);
  const paused=await readSession();assert.equal(paused.products.length,2);assert.ok(paused.listingQueue.some(t=>t.sku==='3103'),'paused work remains durable');
  await pop.getByRole('button',{name:'Продолжить',exact:true}).click();
  s = await waitForProducts(3);
  assert.equal(s.products.length,3);
  assert.equal(fetched.filter(id=>id==='3103').length,2,'resume retries the unfinished request exactly once');
  assert.equal(await pop.evaluate(() => chrome.action.getBadgeText({})), '3');

  await pop.locator('#ozon-collect-listings').uncheck();
  await waitForValue(pop,async () => (await chrome.storage.local.get('ozonSession')).ozonSession?.listingEnabled === false);
  await page.evaluate(url => {
    const el = document.createElement('a'); el.href = url; el.textContent = 'fourth';
    document.querySelector('[data-widget="searchResultsV2"]').append(el);
  }, product('3104'));
  await pop.waitForTimeout(2400);
  assert.equal((await pop.evaluate(async () => (await chrome.storage.local.get('ozonSession')).ozonSession)).products.length,3);
  const dl = pop.waitForEvent('download', {timeout:15000});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const file = await dl;
  assert.match(file.suggestedFilename(),/^Ozon - Утюги - 3 - .*\.json$/);

  const exported = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
  assert.equal(exported.products.length,3);
  assert.equal(exported.products[0].breadcrumbs.length,3);
  console.log('✓ opt-in main-results auto-capture, no visible detail tabs, dedup, excluded recommendations, lazy results, mode off, breadcrumb export, badge');
} finally { releaseThird(); await ctx.close(); cleanup(); }
