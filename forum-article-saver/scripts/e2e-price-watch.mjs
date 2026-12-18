// Exercise the packaged MV3 worker with the product tab closed.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchLocal, openPopup, optionsUrl, cleanup, waitForValue } from './harness.mjs';

const url = 'https://www.ozon.ru/product/watch-123456/';
const key = 'priceWatch:ozon:123456';
let price = 1200, status = 200;
const served = [];
let options;
const {ctx,close} = await launchLocal({extraHosts:{'www.ozon.ru':({url:request,headers})=>{
  if(request.pathname==='/favicon.ico')return {status:204,body:''};
  served.push({path:request.pathname,price,status,dest:headers['sec-fetch-dest']});
  if(status===429)return {status,body:'<html><head><title>429 Too many requests</title></head><body>Too many requests</body></html>'};
  return {status, headers:{'cache-control':'no-store'}, body:'<html><body><script type="application/ld+json">'+JSON.stringify({
    '@type':'Product',sku:'123456',name:'Watch fixture',url,offers:{price,priceCurrency:'RUB'}
  })+'</script><div data-widget="webPrice">'+(price-50)+' ₽ С Ozon Картой</div><div data-widget="webIconWithText"><a href="/modal/customs-duty?product_id=123456">≈ 100 ₽ доплата за таможенный платёж</a></div></body></html>'
};},
  'www.cbr.ru': ({url: request}) => {
    const date = request.searchParams.get('date_req')?.replaceAll('/', '.');
    return { status: 200, contentType: 'application/xml', body:
      `<ValCurs Date="${date}"><Valute><CharCode>EUR</CharCode><Nominal>1</Nominal><Value>100,00</Value></Valute></ValCurs>` };
  },
  'www.cbr-xml-daily.ru': () => ({ status: 503, body: '' }),
}});
try {
  const {page,pop} = await openPopup(ctx,url);
  await pop.locator('.ozon-advanced-details > summary').click();
  await pop.locator('.ozon-product-details > summary').click();
  await pop.getByRole('button',{name:'Следить за ценой'}).click();
  await pop.getByRole('button',{name:'Открыть мониторинг'}).waitFor();
  await page.close();
  await pop.close();
  options = await ctx.newPage();
  await options.goto(optionsUrl+'#monitor');
  async function trackTabEvents() { await options.evaluate(() => {
    window.fasTestTabEvents = [];
    chrome.tabs.onCreated.addListener(tab => window.fasTestTabEvents.push({event:'created', at:Date.now(), id:tab.id, active:tab.active, status:tab.status, url:tab.url}));
    chrome.tabs.onUpdated.addListener((id, change, tab) => window.fasTestTabEvents.push({event:'updated', at:Date.now(), id, change, active:tab.active, status:tab.status, url:tab.url}));
    chrome.tabs.onRemoved.addListener(id => window.fasTestTabEvents.push({event:'removed', at:Date.now(), id}));
  }); }
  await trackTabEvents();
  const item = options.locator('.watch-item');
  await item.getByText('Watch fixture').waitFor();
  async function check() {
    await options.evaluate(async key=>{
      await globalThis.__fasPatchWatch(key,{next:0});
      await chrome.alarms.create('price-watch',{when:Date.now()+100});
    },key);
  }
  async function snapshotCount(n) {
    await item.locator('summary').filter({hasText:'('+n+')'}).waitFor({timeout:65000});
  }
  await check();
  await snapshotCount(2);
  price=1050;
  await check();
  await snapshotCount(3);
  const stored = await options.evaluate(async key=>(await globalThis.__fasWatchState(key))[key].points.at(-1), key);
  assert.equal(stored.price,1050,JSON.stringify(served));
  assert.equal(stored.source,'browser');
  assert.ok(served.every(r=>r.dest==='document'),JSON.stringify(served));
  await item.locator('.watch-price').filter({hasText:/1\s?100/}).waitFor();
  await item.locator('svg.price-plot').waitFor();
  for(const width of [320,768,1440,1920]){
    await options.setViewportSize({width,height:800});
    await waitForValue(options,()=>{const card=document.querySelector('.watch-item'),chart=card?.querySelector('.price-chart'),plot=chart?.querySelector('svg.price-plot');return !!card&&!!chart&&!!plot&&Math.abs(card.getBoundingClientRect().width-chart.getBoundingClientRect().width)<=3&&plot.getBoundingClientRect().height<=173&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+1;});
  }
  assert.equal(await item.locator('.price-chart svg circle').count(),4,'All three observations plus selection must be visible by default');
  await item.getByRole('button',{name:/^Браузер ·/}).click();
  await item.getByRole('button',{name:'7 д',exact:true}).click();
  assert.equal(await item.locator('input.price-scrubber').count(),0,'No redundant range slider');
  const graph=item.locator('svg.price-plot');
  const firstPoint=graph.locator('.price-observation').first();
  await firstPoint.hover();
  await item.locator('.price-chart-selection strong').filter({hasText:/1\s?150/}).waitFor();
  await firstPoint.click();
  await graph.focus();await graph.press('Home');
  await item.locator('.price-chart-selection strong').filter({hasText:/1\s?150/}).waitFor();
  await item.locator('.price-chart-selection[data-historical=true]').waitFor();
  await item.getByRole('button',{name:/^К последнему/}).click();
  await item.locator('.price-chart-selection[data-historical=false] strong').filter({hasText:/1\s?000/}).waitFor();
  await item.getByRole('button',{name:/^Браузер ·/}).click();
  await item.getByRole('button',{name:'Всё',exact:true}).click();
  await item.getByRole('button',{name:'Все серии',exact:true}).click();
  const interval=options.locator('#watch-default-interval');
  const itemInterval=item.locator('select');
  await interval.selectOption('30');
  await waitForValue(options,async key=>{
    const d=await globalThis.__fasWatchState([key,'priceWatchIntervalMinutes']);
    return d.priceWatchIntervalMinutes===30&&d[key].next-d[key].checked===30*60000;
  },key);
  await itemInterval.selectOption('60');
  await waitForValue(options,async key=>{
    const w=(await globalThis.__fasWatchState(key))[key];return w.intervalMinutes===60&&w.next-w.checked===60*60000;
  },key);
  await options.reload();
  await trackTabEvents();
  await item.waitFor();
  await waitForValue(options,()=>document.querySelector('#watch-default-interval')?.value==='30'&&document.querySelector('.watch-item select')?.value==='60');
  await itemInterval.selectOption('default');
  await waitForValue(options,async key=>{
    const w=(await globalThis.__fasWatchState(key))[key];return w.intervalMinutes===null&&w.next-w.checked===30*60000;
  },key);
  const save=async button=>{
    const pending=options.waitForEvent('download');
    await button.click();
    const d=await pending;
    return {name:d.suggestedFilename(),text:await readFile(await d.path(),'utf8')};
  };
  const full=await save(options.locator('.watch-export-all').getByRole('button',{name:'JSON',exact:true}));
  assert.match(full.name,/\.json$/);
  assert.ok(full.name.includes('Watch fixture'));

  const report=JSON.parse(full.text);
  assert.equal(report.defaultIntervalMinutes,30);
  assert.equal(report.items.length,1);
  assert.equal(report.items[0].points.length,3);
  assert.equal(report.items[0].points.at(-1).price,1050);
  assert.equal(report.items[0].points.at(-1).pricing.total,1100);
  assert.equal(report.items[0].points.at(-1).pricing.paymentBasis,'card');
  const allCsv=await save(options.locator('.watch-export-all').getByRole('button',{name:'CSV',exact:true}));
  assert.match(allCsv.name,/\.csv$/);
  assert.equal(allCsv.text.trim().split('\r\n').length,4);
  await item.locator('summary').filter({hasText:'История замеров'}).click();
  const csv=await save(item.locator('.watch-history-export').getByRole('button',{name:'CSV',exact:true}));
  assert.equal(csv.text,allCsv.text);
  assert.ok(csv.text.includes('marketplace_duty_rub')&&csv.text.includes('calculated_customs_rub'));
  // Verify a manual monitor check uses the current session, not a stored
  // popup observation; choose manual-only mode to prevent scheduled overlap.
  await itemInterval.selectOption('0');
  await waitForValue(options,async key=>(await globalThis.__fasWatchState(key))[key].intervalMinutes===0,key);
  await options.evaluate(async key=>{await globalThis.__fasPatchWatch(key,{checked:Date.now()-20000});},key);
  price=950;
  await item.getByRole('button',{name:'Проверить сейчас'}).click();
  await snapshotCount(4);
  assert.equal(await options.evaluate(async key=>(await globalThis.__fasWatchState(key))[key].points.at(-1).price,key),950);
  await itemInterval.selectOption('default');
  await waitForValue(options,async key=>(await globalThis.__fasWatchState(key))[key].intervalMinutes===null,key);
  status=429;
  await check();
  await item.getByText(/HTTP 429/).waitFor();
  await snapshotCount(4);
  await waitForValue(options,()=>document.querySelector('.watch-actions button')?.disabled===true);
  await item.getByRole('button',{name:'Удалить'}).click();
  const confirm=options.getByRole('dialog');
  await confirm.getByRole('button',{name:'Отмена'}).click();
  assert.equal(await item.count(),1);
  await item.getByRole('button',{name:'Удалить'}).click();
  await confirm.getByRole('button',{name:'Удалить',exact:true}).click();
  await item.waitFor({state:'detached'});
  console.log('OK: watch from popup, offline tab, alarms, chart, HTTP 429 and removal');
} catch (error) {
  console.error('Mock responses:', served);
  if (options && !options.isClosed()) {
    try {
      const diagnostics = await options.evaluate(async key => ({
        watch: (await globalThis.__fasWatchState(key))[key],
        tabs: (await chrome.tabs.query({})).map(({id, active, status, discarded, url}) => ({id, active, status, discarded, url})),
        events: await chrome.runtime.sendMessage({type:'fas/debug-read'}),
        tabEvents: window.fasTestTabEvents,
      }), key);
      console.error('Watch test diagnostics:', JSON.stringify(diagnostics));
    } catch (diagnosticError) { console.error('Could not read test diagnostics:', diagnosticError.message); }
  }
  throw error;
}
finally { await close(); cleanup(); }
