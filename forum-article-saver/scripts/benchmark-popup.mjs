// Production assets and synthetic WebExtension replies. No real profile or site.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chromium } from 'playwright-core';

const dir = process.env.BENCH_DIST || 'dist/chrome-mv3';
const read = name => readFileSync(join(dir, name));
const round = value => Math.round(value * 100) / 100;
function size(names) {
  const sources = [...new Set(names)].map(read);
  if (!sources.length) throw Error('Missing production entry');
  return {
    raw: sources.reduce((n, file) => n + file.length, 0),
    gzip: sources.reduce((n, file) => n + gzipSync(file, {level: 9}).length, 0),
  };
}
const entries = { background: size(['background.js']), content: size(['content-scripts/extract.js']) };
for (const html of readdirSync(dir).filter(name => name.endsWith('.html'))) {
  const paths = [...read(html).toString().matchAll(/(?:src|href)="\/?([^"]+\.(?:js|css))"/g)].map(m => m[1]);
  for (const ext of ['js', 'css']) {
    const assets = paths.filter(path => path.endsWith('.' + ext));
    if (assets.length) entries[html.replace('html', ext)] = size(assets);
  }
}
console.log(JSON.stringify({ entries }));
if (process.argv.includes('--check-size')) {
  for (const [name, kib] of Object.entries({ 'popup.js': 80, background: 175 })) {
    if (!entries[name] || entries[name].gzip > kib * 1024) throw Error(name + ' exceeds ' + kib + ' KiB gzip');
  }
  process.exit(0);
}

function installMocks(manifest) {
  const calls = window.counts = { messages: 0, reads: 0, writes: 0, longTasks: 0, workRequests: 0 };
  const event = { addListener() {}, removeListener() {} };
  const storage = {
    onChanged: event,
    async get() { calls.reads++; return {}; },
    async set() { calls.writes++; },
    async remove() { calls.writes++; },
  };
  const tab = { id: 1, title: 'Synthetic article', url: 'https://example.org/article', active: true };
  window.browser = {
    storage: { local: storage, sync: storage, session: storage, onChanged: event },
    i18n: { getUILanguage: () => 'en' },
    runtime: {
      id: 'benchmark', getManifest: () => manifest, getURL: name => new URL(name, location.href).href,
      getPlatformInfo: async () => ({ os: 'linux' }), onMessage: event,
      async sendMessage(message) { calls.messages++; if (message.type === "fas/work") calls.workRequests++; return null; },
    },
    tabs: {
      query: async () => [tab], get: async () => tab,
      async sendMessage(_, msg) {
        calls.messages++;
        if (msg.type === 'fas/ping') return true;
        if (msg.type === 'fas/detect') return { id: 'article', kind: 'article', label: 'Article', title: tab.title };
        throw Error('Unexpected message: ' + msg.type);
      },
    },
    permissions: { contains: async () => false, onAdded: event, onRemoved: event },
  };
  new PerformanceObserver(list => { calls.longTasks += list.getEntries().length; }).observe({ type: 'longtask' });
  const observer = new MutationObserver(() => {
    if (!document.querySelector('.popup[data-site-state="ready"] button.primary:enabled')) return;
    window.readyMs = performance.now();
    observer.disconnect();
  });
  observer.observe(document, { childList: true, subtree: true, attributes: true });
}

const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', svg: 'image/svg+xml' };
const assets = new Map();
for (const name of readdirSync(dir, { recursive: true })) {
  const type = mime[name.split('.').pop()];
  if (type) assets.set('/' + name.replaceAll('\\', '/'), { type, data: read(name) });
}
const server = createServer((req, res) => {
  const asset = assets.get(req.url);
  if (!asset) return res.writeHead(404).end();
  res.writeHead(200, {
    'content-type': asset.type, 'cache-control': 'public, max-age=600',
    'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'",
  }).end(asset.data);
});
const idleMs = Number(process.env.BENCH_IDLE_MS || 500);
if (!Number.isInteger(idleMs) || idleMs < 100 || idleMs > 20000) throw Error("Expected idle window 100..20000 ms");
const n = Number(process.env.BENCH_RUNS || 20);
if (!Number.isInteger(n) || n < 1 || n > 200) throw Error('Expected 1..200 paired samples');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true });
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const results = { cold: [], warm: [] };
  for (let i = 0; i < n; i++) {
    const context = await browser.newContext({ viewport: { width: 400, height: 600 }, locale: 'en-US' });
    await context.addInitScript(installMocks, JSON.parse(read('manifest.json')));
    for (const samples of Object.values(results)) {
      const page = await context.newPage();
      const session = await context.newCDPSession(page);
      await session.send('Performance.enable');
      const metrics = async () => Object.fromEntries((await session.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
      const errors = [];
      page.on('pageerror', e => { errors.push(e); console.error(e.message); });
      page.on('request', req => {
        if (!req.url().startsWith(origin + '/')) errors.push(Error('Unexpected network request'));
      });
      await page.goto(origin + '/popup.html');
      await page.waitForFunction(() => window.readyMs && performance.getEntriesByName('first-contentful-paint').length, null, {timeout: 3000});
      const before = await metrics();
      await new Promise(resolve => setTimeout(resolve, idleMs));
      const after = await metrics();
      const data = await page.evaluate(() => ({
        ...window.counts, readyMs: window.readyMs, fcpMs: performance.getEntriesByName('first-contentful-paint')[0].startTime,
        domMs: performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd,
        requests: performance.getEntriesByType('resource').length,
        cached: performance.getEntriesByType('resource').filter(item => item.transferSize === 0).length,
      }));
      if (errors.length) throw errors[0];
      samples.push({ ...data, heapMiB: after.JSHeapUsedSize / 1048576,
        idleTaskMs: (after.TaskDuration - before.TaskDuration) * 1000 });
      await page.close();
    }
    await context.close();
  }
  for (const [mode, samples] of Object.entries(results)) {
    const stats = {};
    for (const key of Object.keys(samples[0])) {
      const values = samples.map(sample => sample[key]).sort((a,b) => a-b);
      stats[key] = { median: round((values[Math.floor((n-1)/2)] + values[Math.floor(n/2)]) / 2),
        p95: round(values[Math.ceil(n * .95)-1]), max: round(values[n-1]) };
    }
    console.log(JSON.stringify({ chromium: browser.version(), mode, n, idleMs, stats }));
  }
} finally {
  await browser.close();
  server.close();
}
