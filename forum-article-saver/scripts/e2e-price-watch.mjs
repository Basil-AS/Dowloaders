// Exercise the packaged MV3 worker with the product tab closed.
import assert from 'node:assert/strict';
import { launchLocal, openPopup, optionsUrl, cleanup } from './harness.mjs';

const url = 'https://www.ozon.ru/product/watch-123456/';
const key = 'priceWatch:ozon:123456';
let price = 1200, status = 200;
const served = [];
const {ctx,close} = await launchLocal({extraHosts:{'www.ozon.ru':({url:request})=>{
  served.push({path:request.pathname,price,status});
  return {status, headers:{'cache-control':'no-store'}, body:'<html><body><script type="application/ld+json">'+JSON.stringify({
    '@type':'Product',sku:'123456',name:'Watch fixture',url,offers:{price,priceCurrency:'RUB'}
  })+'</script></body></html>'
};}}});
try {
  const {page,pop} = await openPopup(ctx,url);
  await pop.getByRole('button',{name:'Следить за ценой'}).click();
  await pop.getByRole('button',{name:'Открыть мониторинг'}).waitFor();
  await page.close();
  await pop.close();
  const options = await ctx.newPage();
  await options.goto(optionsUrl+'#monitor');
  const item = options.locator('.watch-item');
  await item.getByText('Watch fixture').waitFor();
  async function check() {
    await options.evaluate(async key=>{
      const w=(await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({[key]:{...w,next:0}});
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
  const stored = await options.evaluate(async key=>(await chrome.storage.local.get(key))[key].points.at(-1), key);
  assert.equal(stored.price,1050,JSON.stringify(served));
  await item.locator('.watch-price').filter({hasText:/1\s?050/}).waitFor();
  await item.locator('svg').waitFor();
  status=429;
  await check();
  await item.getByText(/HTTP 429/).waitFor();
  await snapshotCount(3);
  await item.getByRole('button',{name:'Удалить'}).click();
  const confirm=options.getByRole('dialog');
  await confirm.getByRole('button',{name:'Отмена'}).click();
  assert.equal(await item.count(),1);
  await item.getByRole('button',{name:'Удалить'}).click();
  await confirm.getByRole('button',{name:'Удалить',exact:true}).click();
  await item.waitFor({state:'detached'});
  console.log('OK: watch from popup, offline tab, alarms, chart, HTTP 429 and removal');
} catch (error) { console.error('Mock responses:',served); throw error; }
finally { await close(); cleanup(); }
