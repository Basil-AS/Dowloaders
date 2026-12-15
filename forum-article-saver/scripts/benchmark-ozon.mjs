// Installed Chromium extension, synthetic listing and detail responses only.
// Run from a built extension directory with the same Chromium for both revisions.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanup, launch, openPopup } from './harness.mjs';

const total = Number(process.env.FAS_OZON_SAMPLES ?? 12);
assert.ok(Number.isInteger(total) && total >= 2 && total <= 100);
const origin = 'https://www.ozon.ru';
const listing = origin + '/search/?text=benchmark';
const productPath = sku => '/product/test-' + sku + '/';
const skus = Array.from({length: total}, (_, index) => String(10000000 + index));
const listingHtml = '<html><body><main data-widget="searchResultsV2">' + skus.map(sku =>
  '<article class="tile-root"><a href="' + productPath(sku) + '">Test product</a></article>'
).join('') + '</main></body></html>';

const context = await launch();
let requests = 0;
try {
  await context.route(origin + '/**', async route => {
    const { pathname } = new URL(route.request().url());
    const sku = pathname.match(/^\/product\/test-(\d+)\/$/)?.[1];
    if (!sku) return route.fulfill({ contentType: 'text/html', body: listingHtml });
    requests++;
    await new Promise(resolve => setTimeout(resolve, 120));
    const data = { '@type': 'Product', sku, url: origin + productPath(sku), name: 'Test product',
      description: 'Synthetic benchmark', offers: { price: 250, priceCurrency: 'RUB' } };
    return route.fulfill({ contentType: 'text/html', body:
      '<html><body><script type="application/ld+json">' + JSON.stringify(data) + '</script></body></html>' });
  });
  const { pop } = await openPopup(context, listing);
  await pop.locator('#ozon-collect-listings').check();
  await pop.locator('#ozon-format').selectOption('json');
  const modern = await pop.evaluate(async () =>
    (await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'}).catch(() => undefined)) !== undefined);
  const started = performance.now();
  await pop.getByRole('button', {name:'Начать запись', exact:true}).click();
  let firstMs;
  const deadline = started + total * 3000 + 10000;
  while (performance.now() < deadline) {
    const count = await pop.evaluate(async useMessage => {
      const session = useMessage ? await chrome.runtime.sendMessage({type:'fas/ozon-snapshot'})
        : (await chrome.storage.local.get('ozonSession')).ozonSession;
      return session?.products?.length ?? 0;
    }, modern);
    if (count > 0) firstMs ??= performance.now() - started;
    if (count === total) break;
    await pop.waitForTimeout(200);
  }
  const collectedMs = performance.now() - started;
  assert.ok(collectedMs < deadline - started, 'Collection timed out');
  const download = pop.waitForEvent('download', {timeout: 15000});
  download.catch(() => {});
  const exportStart = performance.now();
  await pop.getByRole('button', {name:'Стоп и скачать'}).click();
  const data = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  const exportMs = performance.now() - exportStart;
  assert.deepEqual(data.products.map(p => p.sku).sort(), skus);
  assert.equal(requests, total, 'A request should correspond to one captured SKU');
  console.log('FAS_OZON_BENCH', JSON.stringify({
    total, requests, firstMs: Math.round(firstMs), collectedMs: Math.round(collectedMs),
    skuPerMinute: Math.round(total * 60000 / collectedMs), exportMs: Math.round(exportMs),
  }));
} finally {
  await context.close();
  cleanup();
}
