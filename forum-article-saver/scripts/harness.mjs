// Общий стенд для e2e и скриншотов: собранное расширение (dist/chrome-mv3) в Chromium + моки площадок.
import { chromium } from 'playwright-core';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dist = path.resolve(process.env.FAS_EXTENSION_BUILD_DIR ?? 'dist/chrome-mv3');
// Chromium derives an unpacked extension ID from its canonical path.
const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'fas-e2e-'));
const extPath = path.join(tmp, 'ext');
fs.cpSync(dist, extPath, { recursive: true });
// activeTab нельзя получить без реального клика по иконке → в тестовой копии даём host_permissions
const mf = JSON.parse(fs.readFileSync(path.join(extPath, 'manifest.json'), 'utf8'));
mf.host_permissions = ['<all_urls>'];
fs.writeFileSync(path.join(extPath, 'manifest.json'), JSON.stringify(mf));
const extId = [...crypto.createHash('sha256').update(extPath).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('');

const enc = s => Buffer.from([...s].map(c => { const n = c.charCodeAt(0); return n >= 0x410 && n <= 0x44f ? n - 0x410 + 0xc0 : n < 128 ? n : 63; }));
const mkPost = n => ({ id: 1000 + n, post_number: n, username: 'user' + n, name: n % 2 ? 'Имя ' + n : 'user' + n, created_at: '2024-05-01T10:00:00Z', reply_to_post_number: n > 1 ? n - 1 : null, actions_summary: [{ id: 2, count: n % 3 }],
  cooked: n === 2 ? '<aside class="quote"><div class="title">user1:</div><blockquote><p>цитата 1</p></blockquote></aside><p>ответ <a href="https://x.io">ссылка</a></p><pre><code>ls -la</code></pre>' : `<p>пост номер ${n}</p>` });
const stream = Array.from({ length: 45 }, (_, i) => 1001 + i);
const topic = { title: 'Блокировка Telegram', slug: 'slug', created_at: '2024-05-01T10:00:00Z', tags: ['a'], post_stream: { stream, posts: stream.slice(0, 20).map(i => mkPost(i - 1000)) } };
const t1 = (id, parent, body) => ({ kind: 't1', data: { id, name: 't1_' + id, parent_id: parent, author: 'u' + id, body, score: 3, created_utc: 1712000000, replies: '' } });
const pda = '<table class="ipbtable" data-post="1"><tr><td class="row2" id="ph-1-d2">01.01.24 Сообщение #1</td><td><span class="normalname"><a>Вася</a></span><a title="Ссылка на это сообщение">1</a></td><td><div class="postcolor">привет<div>блок</div></div></td></tr></table>';
const SITES = {
  discourse: { url: 'https://ntc.party/t/slug/18333/178', html: '<html><head><meta name="generator" content="Discourse 3.3"></head><body>x</body></html>', paged: true },
  habr: { url: 'https://habr.com/ru/news/806591/', html: '<html><body>x</body></html>', comments: true },
  reddit: { url: 'https://www.reddit.com/r/K/comments/p/slug/', html: '<html><body>x</body></html>', comments: true },
  '4pda': { url: 'https://4pda.to/forum/index.php?showtopic=1', html: '<html><body><h1 itemprop="name">Тема 4pda</h1><span class="pagelink-menu">1 страниц</span></body></html>', paged: true },
  article: { url: 'https://blog.example.com/posts/hello', html: `<html><head><title>Привет, мир | Блог</title></head><body><nav><a href="/">Главная</a></nav><article><h1>Привет, мир</h1>${'<p>Это длинный абзац обычного текста статьи, в котором достаточно слов, запятых, и смысла для того, чтобы алгоритм выделения основного содержимого признал его частью материала. <a href="https://example.org/x">источник</a></p>'.repeat(8)}</article><footer>Подвал сайта</footer></body></html>` },
  unsupported: { url: 'https://example.com/', html: '<html><body>x</body></html>' },
};

// Test-only access to the installed extension's authoritative price store.
// Do not use production debug endpoints or retained legacy snapshots.
async function installPriceHistoryHarness(ctx){
  await ctx.addInitScript(()=>{
    if(location.protocol!=='chrome-extension:')return;
    const run=(stores,mode,work)=>new Promise((resolve,reject)=>{
      const opened=indexedDB.open('fas-price-history-v4',1);
      opened.onupgradeneeded=()=>opened.transaction.abort();
      opened.onerror=()=>reject(opened.error);
      opened.onsuccess=()=>{
        const db=opened.result,tx=db.transaction(stores,mode);
        let result;
        tx.oncomplete=()=>{db.close();resolve(result);};
        tx.onabort=()=>{db.close();reject(tx.error??Error('Price harness transaction aborted'));};
        try{work(tx,value=>{result=value;});}catch(e){try{tx.abort();}catch{}reject(e);}
      };
    });
    const read=key=>run(['heads','orders','points'],'readonly',(tx,done)=>{
      const id=key.slice('priceWatch:'.length);
      const head=tx.objectStore('heads').get(id),order=tx.objectStore('orders').get(id);
      const rows=tx.objectStore('points').getAll(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]));
      rows.onsuccess=()=>{
        if(!head.result){done(undefined);return;}
        const bySeq=new Map(rows.result.map(row=>[row.seq,row.point]));
        done({...head.result.meta,points:order.result.refs.map(ref=>bySeq.get(ref.seq))});
      };
    });
    globalThis.__fasWatchState=async keys=>{
      const list=typeof keys==='string'?[keys]:keys;
      return Object.fromEntries(await Promise.all(list.map(async key=>[
        key,key.startsWith('priceWatch:')?await read(key):key==='priceWatchIntervalMinutes'?
          await run(['config'],'readonly',(tx,done)=>{const r=tx.objectStore('config').get('current');r.onsuccess=()=>done(r.result.minutes);}):
          (await chrome.storage.local.get(key))[key],
      ])));
    };
    globalThis.__fasSeedWatches=async items=>{
      await run(['config','heads','orders','points'],'readwrite',(tx,done)=>{
        const config=tx.objectStore('config').get('current');
        config.onsuccess=()=>{
          if(!config.result){tx.abort();return;}
          for(const {points,...meta} of items){
            tx.objectStore('heads').add({id:meta.id,meta,count:points.length});
            tx.objectStore('orders').add({id:meta.id,nextSequence:points.length,refs:points.map((point,seq)=>({seq,at:point.at}))});
            points.forEach((point,seq)=>tx.objectStore('points').add({id:meta.id,seq,point}));
          }
          done(true);
        };
      });
      await chrome.storage.local.set({priceWatchV4Changed:{id:null,token:crypto.randomUUID()}});
    };
    globalThis.__fasPatchWatch=(key,patch)=>run(['heads'],'readwrite',(tx,done)=>{
      const store=tx.objectStore('heads'),r=store.get(key.slice('priceWatch:'.length));
      r.onsuccess=()=>{
        if(!r.result){tx.abort();return;}
        store.put({...r.result,meta:{...r.result.meta,...patch}});done(true);
      };
    });
  });
}
export async function launch({ colorScheme = 'light', locale = 'ru-RU' } = {}) {
const ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile-' + colorScheme + locale), {
  executablePath: process.env.CHROMIUM ?? (fs.existsSync('/opt/pw-browsers/chromium')?'/opt/pw-browsers/chromium':chromium.executablePath()), headless: false, acceptDownloads: true, colorScheme, locale,
  args: [...(process.env.FAS_HEADED==='1'?[]:['--headless=new']), '--no-sandbox', `--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
});
await installPriceHistoryHarness(ctx);
await ctx.route('**/*', r => {
  const u = new URL(r.request().url());
  const j = o => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
  if (u.protocol === 'chrome-extension:') return r.continue();
  if (u.host === 'ntc.party') {
    if (u.pathname === '/t/18333.json') return j(topic);
    if (u.pathname === '/t/18333/posts.json') return j({ post_stream: { posts: u.searchParams.getAll('post_ids[]').map(Number).map(i => mkPost(i - 1000)) } });
  }
  if (u.host === 'habr.com') {
    if (u.pathname.endsWith('/comments/')) return j({ threads: [1], comments: { 1: { id: 1, parentId: 0, author: { alias: 'a' }, timePublished: '2024-04-01T11:00:00Z', score: 5, message: '<p>корень</p>' } } });
    if (u.pathname.includes('/kek/v2/')) return j({ titleHtml: 'Habr тест', author: { alias: 'v' }, timePublished: '2024-04-01T10:00:00Z', textHtml: '<p>текст</p>' });
  }
  if (u.host === 'www.reddit.com' && u.pathname.includes('.json')) return j([{ data: { children: [{ data: { title: 'Reddit тест', selftext: 'т', author: 'op', subreddit: 'K', score: 1, num_comments: 1, created_utc: 1712000000, is_self: true } }] } }, { data: { children: [t1('a', 't3_p', 'коммент')] } }]);
  if (u.host === '4pda.to' && u.searchParams.has('st')) return r.fulfill({ status: 200, contentType: 'text/html; charset=windows-1251', body: enc(`<html><body>${pda}</body></html>`) });
  const s = Object.values(SITES).find(s => new URL(s.url).host === u.host);
  return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: s?.html ?? 'x' });
});


return ctx;
}
// Chrome Testing's unpacked-extension runtime.reload unloads the test extension
// without reloading it into the running Playwright profile. Reopening its page
// is blocked until Chromium starts again with --load-extension. Keep the same
// persistent test profile so extension storage survives this browser restart.
export async function restart(ctx,options={}){
  await ctx.close();
  return launch(options);
}
export { extId, SITES };

// Seed the actual persistent test profile using a minimal legacy extension
// at the same unpacked path/ID. No current worker runs before the seed exists.
export async function seedLegacyPriceProfile(values){
  const manifestPath=path.join(extPath,'manifest.json'),original=fs.readFileSync(manifestPath,'utf8');
  let ctx;
  try{
    const manifest=JSON.parse(original);manifest.version='3.0.0';manifest.permissions=['storage'];
    fs.writeFileSync(manifestPath,JSON.stringify(manifest));
    ctx=await launch();
    const page=await ctx.newPage();await page.goto('chrome-extension://'+extId+'/popup.html');
    await page.evaluate(data=>chrome.storage.local.set(data),values);
  }finally{
    try{await ctx?.close();}finally{fs.writeFileSync(manifestPath,original);}
  }
}

export const popupUrl = `chrome-extension://${extId}/popup.html`;
export const optionsUrl = `chrome-extension://${extId}/options.html`;

/** Открывает страницу сайта и popup расширения, привязанный к её вкладке. */
export async function openPopup(ctx, siteUrl, viewport) {
  const page = await ctx.newPage();
  await page.goto(siteUrl);
  const pop = await ctx.newPage(viewport ? { viewport } : undefined);
  // Inspect the durable rows directly in the extension origin. Never add a
  // production debug endpoint or mistake the preserved legacy backup for current data.
  await pop.addInitScript(()=>{
    globalThis.__fasReadRecording=key=>new Promise((resolve,reject)=>{
      const opened=indexedDB.open('fas-recordings-v4');
      opened.onupgradeneeded=()=>opened.transaction.abort();
      opened.onerror=()=>resolve(null);
      opened.onsuccess=()=>{
        const db=opened.result;
        if(!db.objectStoreNames.contains('headers')){db.close();resolve(null);return;}
        const tx=db.transaction(['headers','rows'],'readonly');
        const header=tx.objectStore('headers').get(key);
        const rows=tx.objectStore('rows').index('namespace').getAll(key);
        tx.oncomplete=()=>{
          db.close();
          const head=header.result;
          if(!head?.meta){resolve(null);return;}
          const value={...head.meta};
          for(const name of head.collections)value[name]=rows.result.filter(r=>r.collection===name).sort((a,b)=>a.order-b.order).map(r=>r.value);
          resolve(value);
        };
        tx.onabort=()=>{db.close();reject(tx.error);};
      };
    });
  });
  await pop.goto(popupUrl);
  const tabId = await pop.evaluate(async u => (await chrome.tabs.query({})).filter(t => t.url === u).sort((a, b) => b.id - a.id)[0].id, siteUrl);
  await pop.goto(`${popupUrl}?tabId=${tabId}`);
  // A loading label is now visible immediately, long before the actual
  // content script has detected its site. Wait for a resolved page state.
  await pop.waitForSelector('.popup[data-site-state]:not([data-site-state="loading"])');
  return { page, pop };
}

export const cleanup = () => fs.rmSync(tmp, { recursive: true, force: true });

/** Браузер, у которого GitHub и 4PDA — это локальный HTTPS-сервер (см. local-mock.mjs). */
export async function launchLocal({ colorScheme = 'light', locale = 'ru-RU', extraHosts = {}, timezoneId } = {}) {
  const { startMock } = await import('./local-mock.mjs');
  const mock = await startMock(path.join(tmp, 'tls'), extraHosts);
  const ctx = await chromium.launchPersistentContext(path.join(tmp, `profile-local-${mock.port}`), {
    executablePath: process.env.CHROMIUM ?? (fs.existsSync('/opt/pw-browsers/chromium')?'/opt/pw-browsers/chromium':chromium.executablePath()), headless: false, acceptDownloads: true, colorScheme, locale, timezoneId,
    args: [...(process.env.FAS_HEADED==='1'?[]:['--headless=new']), '--no-sandbox', '--no-proxy-server', '--ignore-certificate-errors', `--host-resolver-rules=${mock.resolverRules}`, `--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
  });
  await installPriceHistoryHarness(ctx);
  return { ctx, mock, close: async () => { await ctx.close(); mock.close(); } };
}

/** Poll resolved values explicitly: a Promise object is truthy even when it resolves false. */
export async function waitForValue(page,predicate,arg=null,{timeout=15000}={}) {
  const end=Date.now()+timeout;
  do {
    if(await page.evaluate(predicate,arg))return;
    await new Promise(resolve=>setTimeout(resolve,150));
  }while(Date.now()<end);
  throw Error('Timed out waiting for resolved browser condition: '+String(predicate));
}
