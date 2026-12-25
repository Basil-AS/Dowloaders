// Real Chromium MV3 extension with synthetic Ozon listing pages; no marketplace traffic.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, openPopup, cleanup, waitForValue } from './harness.mjs';

const origin = 'https://www.ozon.ru';
const search = origin + '/search/?text=iron&tracking=remove-me';
const product = id => origin + '/product/iron-' + id + '/';
const attr = value => JSON.stringify(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g,'&lt;');
const state = (name, value) => '<div id="state-' + name + '-1-default-1" data-state="' + attr(value) + '"></div>';
const lazyDetails = id => id!=='3104'?'':`
  ${state('paginator',{layoutContainer:'pdpPage2column',nextPage:new URL(product(id)).pathname+'?layout_container=pdpPage2column&private=DO_NOT_EXPORT'})}
  ${state('webGallery',{sku:id,images:[{src:'https://ir.ozone.ru/s3/multimedia-1-a/100.jpg'},{src:'https://ir.ozone.ru/s3/multimedia-1-b/101.jpg'}]})}
  <div style="height:2400px"></div><div id="lazy-details" data-widget="paginator" style="min-height:300px"></div>
  <script>window.addEventListener('scroll',()=>{
    const el=document.getElementById('lazy-details');
    if(el.childElementCount||el.getBoundingClientRect().top>innerHeight)return;
    el.innerHTML='<div data-widget="webDescription"><h2>Описание</h2><p>Полное описание после прокрутки.</p></div><div data-widget="webDescription"><h3>Состав</h3><p>AQUA, GLYCERIN, ZINC PCA</p></div><div data-widget="webCharacteristics"><dl><dt>Тип</dt><dd>Средство ухода</dd></dl><dl><dt>Объем, мл</dt><dd>50</dd></dl></div><div data-widget="webAddToCart"><span>В корзину</span><span>Доставим завтра</span></div><div data-widget="webCoupon">Купон 10% при заказе от 500 ₽</div>';
  });</script>`;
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
  ${lazyDetails(id)}
  </body></html>`;
const results = `<html><body>
  <nav><a href="${product('9000')}">site suggestions</a></nav>
  <aside data-widget="recommendations"><a href="${product('9001')}">recommendations</a></aside>
  <div data-widget="searchResultsV2">
    <article class="tile-root"><a href="${product('3101')}?from=search">first</a><a href="${product('3101')}">duplicate</a></article>
    <aside data-widget="recommendations"><a href="${product('9002')}">inline recommendations</a></aside>
    <div data-widget="tileGridDesktop"><div><span>Вы смотрели</span></div><div class="tile-root"><a href="${product('9003')}">Viewed</a></div></div>
    <div data-widget="tileGridDesktop"><div>Подобрали для вас</div><div class="tile-root"><a href="${product('9004')}">Suggested</a></div></div>
    <div data-widget="tileScrollDesktop"><a href="${product('9005')}">Carousel</a></div>
    <article class="tile-root"><a href="${product('3102')}">second</a></article>
  </div></body></html>`;

const ctx = await launch();
const fetched = [];let activeRequests=0,peakRequests=0;const starts=[];
// Hold the third response until the pause has been durably acknowledged.
let markThirdStarted, releaseThird, releaseFifth;
const fifthResponse = new Promise(resolve => { releaseFifth = resolve; });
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
        else if(id==='3105')await fifthResponse;
        else if(['3101','3102'].includes(id))await new Promise(r=>setTimeout(r,3500));
        return await route.fulfill({ status:200, contentType:'text/html; charset=utf-8', body:detail(id) });
      }finally{activeRequests--;}
    }
    return route.fulfill({ status:200, contentType:'text/html; charset=utf-8', body:results });
  });
  const { page, pop } = await openPopup(ctx, search);
  await pop.getByText('Выдача Ozon', {exact:false}).waitFor();
  assert.equal(await pop.locator('.source-kind').innerText(),'Выдача товаров');
  await pop.getByRole('combobox',{name:'Режим сбора'}).waitFor();
  await pop.locator('#ozon-collect-listings').waitFor({state:'visible'});
  await pop.locator('#ozon-collect-listings').check();
  await pop.locator('#ozon-format').selectOption('json');
  await pop.getByRole('button', {name:'Начать запись'}).click();
  const readSession = () => pop.evaluate(async () => (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})));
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
  assert.ok(!fetched.some(id=>id.startsWith('9')),'no recommendation, browsing-history or carousel requests');
  assert.equal(await pop.evaluate(() => chrome.action.getBadgeText({})), '2');

  // An empty queue stays idle across periodic scans and manual rescans.
  await pop.getByRole('button',{name:/Сканировать снова|Повторно проверить страницу/}).click();
  await pop.waitForTimeout(3600);
  assert.equal((await readSession()).listingStats.phase,'waiting');
  assert.equal(fetched.length,2);
  assert.deepEqual((await readSession()).listingQueue,[],'completed work must be removed from durable queue');
  await pop.getByText(/Готово · прокрутите выдачу|Очередь пуста/).waitFor({timeout:5000});
  // An unrelated open listing must not join an existing recording implicitly.
  const unrelated=await ctx.newPage();await unrelated.goto(origin+'/search/?text=unrelated');
  await unrelated.evaluate(url=>{document.querySelector('[data-widget="searchResultsV2"]').innerHTML='<article class="tile-root"><a href="'+url+'">Unrelated product</a></article>';},product('9191'));
  await pop.waitForTimeout(3000);
  assert.ok(!fetched.includes('9191'),'unattached listing must not be fetched');
  await unrelated.close();
  await page.evaluate(url => {
    history.replaceState({},'',location.pathname+location.search+'&tracking2=changed');
    const el = document.createElement('article');
    el.className = 'tile-root';
    const a = document.createElement('a'); a.href = url; a.textContent = 'third';
    el.append(a);
    document.querySelector('[data-widget="searchResultsV2"]').append(el);
  }, product('3103'));
  await waitForValue(pop,async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.listingQueue?.some(t=>t.sku==='3103'));
  let requestTimer;
  try {
    await Promise.race([thirdStarted,new Promise((_,reject)=>{requestTimer=setTimeout(()=>reject(new Error('Third detail request did not start')),10000);})]);
  } finally {clearTimeout(requestTimer);}
  assert.ok(activeRequests>0,'pause must interrupt an in-flight detail request');
  await pop.getByRole('button',{name:'Пауза записи',exact:true}).click();
  await waitForValue(pop,async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.paused===true);
  releaseThird();
  await pop.waitForTimeout(4000);
  const paused=await readSession();assert.equal(paused.products.length,2);assert.ok(paused.listingQueue.some(t=>t.sku==='3103'),'paused work remains durable');
  await pop.getByRole('button',{name:'Продолжить запись',exact:true}).click();
  s = await waitForProducts(3);
  assert.equal(s.products.length,3);
  assert.equal(fetched.filter(id=>id==='3103').length,2,'resume retries the unfinished request exactly once');
  assert.equal(await pop.evaluate(() => chrome.action.getBadgeText({})), '3');

  // The initial HTML for 3104 contains the product identity, but the ingredient
  // section is created by a page script only after a normal page scroll.
  const tabsBefore=await pop.evaluate(async()=> (await chrome.tabs.query({})).map(t=>t.id).sort());
  await page.evaluate(url=>{
    const article=document.createElement('article');article.className='tile-root';
    const a=document.createElement('a');a.href=url;a.textContent='deferred detail';article.append(a);
    document.querySelector('[data-widget="searchResultsV2"]').append(article);
  },product('3104'));
  s=await waitForProducts(4,15000);
  const initial=s.products.find(p=>p.sku==='3104');
  assert.equal(initial.detailsStatus,'deferred');
  assert.equal(initial.enrichmentWarning,'DEFERRED_EXPLICIT_READ');
  assert.equal(initial.detailSource,'html');
  assert.equal(fetched.filter(id=>id==='3104').length,1,'no automatic second navigation');
  assert.deepEqual(await pop.evaluate(async()=> (await chrome.tabs.query({})).map(t=>t.id).sort()),tabsBefore,'primary queue must not open helper tabs');
  const sourceId=await pop.evaluate(async url=>(await chrome.tabs.query({})).find(t=>t.url===url)?.id,page.url());
  const enrichment=await pop.evaluate(tabId=>chrome.runtime.sendMessage({type:'fas/ozon-listing-enrich',tabId}),sourceId);
  assert.ok(!enrichment.error,enrichment.error);
  await waitForValue(pop,async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.products?.find(p=>p.sku==='3104')?.detailsStatus==='observed',null,{timeout:45000});
  s=await readSession();
  const hydrated=s.products.find(p=>p.sku==='3104');
  assert.equal(hydrated.detailsStatus,'observed','do not accept first HTML as full when lower sections are deferred');
  assert.equal(hydrated.detailSource,'rendered');
  assert.equal(hydrated.captureSource.kind,'listing');
  assert.equal(hydrated.composition,'AQUA, GLYCERIN, ZINC PCA');
  assert.equal(hydrated.images.length,2);
  assert.equal(hydrated.price,150);
  assert.equal(hydrated.cardPrice,120);
  assert.equal(hydrated.deliveries[0].etaText,'завтра');
  assert.deepEqual(hydrated.couponTerms,['Купон 10% при заказе от 500 ₽']);
  assert.ok(!hydrated.enrichmentWarning);
  assert.equal(fetched.filter(id=>id==='3104').length,2,'only the explicitly requested normal navigation after initial HTML');
  assert.deepEqual(await pop.evaluate(async()=> (await chrome.tabs.query({})).map(t=>t.id).sort()),tabsBefore,'helper tab must be closed');

  await pop.locator('#ozon-collect-listings').uncheck();
  await waitForValue(pop,async () => (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.listingEnabled === false);
  await page.evaluate(url => {
    const el = document.createElement('a'); el.href = url; el.textContent = 'fourth';
    document.querySelector('[data-widget="searchResultsV2"]').append(el);
  }, product('3105'));
  const outsideCard=await ctx.newPage();await outsideCard.goto(product('9192'));
  await pop.waitForTimeout(2400);
  await outsideCard.close();
  assert.equal((await pop.evaluate(async () => (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})))).products.length,4);
  // Cancellation keeps pending work. Confirmation invalidates a late response
  // without deleting the recording, and the next scan cannot auto-refill it.
  await pop.locator('#ozon-collect-listings').check();
  await waitForValue(pop,async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.listingQueue?.some(t=>t.sku==='3105'));
  const deadline=Date.now()+10000;
  while (!fetched.includes('3105') && Date.now()<deadline) await pop.waitForTimeout(100);
  assert.ok(fetched.includes('3105'));
  const clear=pop.getByRole('button',{name:'Очистить очередь',exact:true});
  await clear.click();
  await pop.locator('dialog').getByRole('button',{name:'Отмена'}).click();
  assert.ok((await readSession()).listingQueue.some(t=>t.sku==='3105'));
  await clear.click();
  await pop.locator('dialog').getByRole('button',{name:'Очистить',exact:true}).click();
  await waitForValue(pop,async()=> (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}))?.listingEnabled === false);
  releaseFifth();
  await pop.waitForTimeout(600);
  const cleared=await readSession();
  assert.deepEqual(cleared.listingQueue,[]);
  assert.equal(cleared.listingStats.queued,0);
  assert.equal(cleared.id,s.id);
  assert.equal(cleared.products.length,4);
  assert.equal(cleared.active,true);
  const dl = pop.waitForEvent('download', {timeout:15000});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const file = await dl;
  assert.match(file.suggestedFilename(),/^Ozon - Утюги - 4 - .*\.json$/);

  const exported = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
  assert.equal(exported.products.length,4);
  assert.equal(exported.products[0].breadcrumbs.length,3);
  assert.equal(exported.products.find(p=>p.sku==='3104').composition,'AQUA, GLYCERIN, ZINC PCA');
  assert.equal(exported.coverage.lowerSectionsObserved,1);
  assert.equal(exported.coverage.fields.composition.filled,1);
  assert.equal(exported.collection.pending,0);
  assert.equal(exported.collection.recordingScope,'listing');
  assert.equal(exported.collection.productsWithoutListingSource,0);
  assert.ok(exported.products.every(p=>p.captureSource.passId));
  assert.equal(exported.unknownParserVersionCount,0);
  assert.ok(!JSON.stringify(exported).includes('DO_NOT_EXPORT'));
  console.log('✓ opt-in main-results auto-capture, no visible detail tabs, dedup, excluded recommendations, lazy results, mode off, breadcrumb export, badge');
} finally { releaseFifth(); releaseThird(); await ctx.close(); cleanup(); }

