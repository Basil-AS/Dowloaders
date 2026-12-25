import {quickCommerceSnapshot} from '../core/quick-commerce';
import {createFastListingWatcher,probeFastListing} from '../core/fast-listing-content';
import { detectMarketplace } from '../core/marketplaces';
import { readUaePage,uaeListingMarket,uaeProductKey } from '../core/uae-marketplaces';
import { createUaeListingWatcher,fetchUaeProduct } from '../core/uae-listing-content';
import { readWatchDocument } from '../core/price-watch-reader';
import { deliverExport } from '../core/export-delivery';
import { ExportReadError } from '../core/export-failure';
import { isFirefoxAndroid } from '../core/platform';
import { readWbPage,createWbWatcher,copyWbPage } from '../core/wildberries-content';
import { wbPageKey } from '../core/wildberries';
import { aliPageKey } from '../core/aliexpress';
import { copyAliPage, createAliWatcher, fetchAliDocument, readAliPage, readRenderedAliPage, revealAliDetails } from '../core/aliexpress-content';
import { pageCache } from '../core/page-cache-client';
import { authorizeRuntimeMessage, parseRuntimeMessage } from '../core/runtime-rpc';
import { createOzonListingWatcher, fetchOzonListingProduct } from '../core/ozon-listing-content';
import { ozonSku } from '../core/ozon';
import { ozonListingType, scanOzonListing } from '../core/ozon-listing';
import { parseOzonSellerPage } from '../core/ozon-details';
import { copyOzonProduct, createOzonWatcher, readRenderedOzonDetails, revealOzonDetails, waitForOzonProduct } from '../core/ozon-content';
import { browser } from 'wxt/browser';
import { ADAPTERS } from '../sites';
import { hostLabel, pickAdapter, runAdapter } from '../core/run';
import { supportsExportCancellation } from '../core/export-lifecycle';
import { createToast } from '../core/toast';
import { t } from '../core/i18n';
import type { DetectResult, Msg, RunResult } from '../core/messages';
import { TtlCache } from '../core/cache';
import { HttpError, PausedError, RateLimitError, abortable, parseRetryAfter, sleep } from '../core/http';
import type { GateReply, TabPhase } from '../core/messages';
import type { BgFetchResult } from '../core/messages';
import type { Ctx, SiteAdapter } from '../core/types';

const HANDLER = '__fasHandler';
const label = (a: SiteAdapter, c: Ctx) => (a.fallback ? hostLabel(c.url) : a.name);

/** Живёт, пока открыта вкладка: докачка после паузы берёт уже скачанное отсюда. */
const cache = new TtlCache();

/** fetch через фоновую страницу: у неё хост-права на api.github.com и токен пользователя. */
const bgFetch: typeof fetch = async (input, init) => {
  const r = (await browser.runtime.sendMessage({
    type: 'fas/fetch',
    url: String(input),
    method: init?.method,
    headers: init?.headers as Record<string, string> | undefined,
    body: typeof init?.body === 'string' ? init.body : undefined,
  } satisfies Msg)) as BgFetchResult | undefined;
  // Фон не достучался (нет хост-прав, например в Firefox, пока не выданы): api.github.com и raw отдают CORS «*», пробуем из страницы без токена.
  if (!r || r.status === 599) {
    try {
      return await globalThis.fetch(String(input), { method: init?.method, headers: init?.headers, body: typeof init?.body === 'string' ? init.body : undefined, credentials: 'omit' });
    } catch {
      if (!r) throw new Error('background unavailable');
    }
  }
  if (!r) throw new Error('background unavailable');
  return new Response(r.status === 204 || r.status === 304 ? null : r.body, { status: r.status, headers: r.headers });
};


/**
 * fetch с общими для всех вкладок правилами: очередь по хосту и общий бан живут в фоне.
 * Своих (same-origin) запросов касается только он; GitHub идёт через bgFetch и свои лимиты.
 */
const makeGated = (clear: boolean,runSignal?:AbortSignal): typeof fetch => {
  let first = clear;
  return async (input, init) => {
    const url = new URL(String(input), location.href);
    const host = url.host;
    const signal=init?.signal&&runSignal?AbortSignal.any([init.signal,runSignal]):init?.signal??runSignal;
    signal?.throwIfAborted();
    const clearNow=first;first=false;
    const ask=async(checkOnly=false)=>{
      try{
        return await abortable(browser.runtime.sendMessage({type:'fas/gate',host,clear:!checkOnly&&clearNow||undefined,checkOnly} satisfies Msg),signal??undefined) as GateReply|undefined;
      }catch(e){signal?.throwIfAborted();throw new Error('Background request gate unavailable');}
    };
    const checkBan=(g:GateReply|undefined)=>{
      if(!g)throw new Error('Background request gate unavailable');
      if(g.ban)throw new RateLimitError(g.ban.status,Math.max(0,g.ban.until-Date.now()),g.ban.until);
    };
    const g=await ask();checkBan(g);
    if(g?.waitMs){
      await sleep(g.waitMs,signal??undefined);
      // A different tab may have received 429 while this request was waiting.
      checkBan(await ask(true));
    }
    signal?.throwIfAborted();
    const res=await globalThis.fetch(input,signal?{...init,signal}:init);
    if (res.status === 429) {
      const retryAfterMs=parseRetryAfter(res.headers.get('retry-after'));
      await browser.runtime.sendMessage({ type: 'fas/ban', host, status: 429, retryAfterMs } satisfies Msg).catch(() => {});
    }
    return res;
  };
};

/** Runtime-скрипт: внедряется по требованию (activeTab), поэтому расширению не нужен доступ ко всем сайтам. */
export default defineContentScript({
  matches: ['<all_urls>'],
  registration: 'runtime',
  main() {
    // Повторная инъекция (в том числе после обновления расширения) заменяет прежний слушатель, а не дублирует его.
    const g = globalThis as unknown as Record<string, ((...a: never[]) => unknown) | undefined>;
    if (g[HANDLER]) browser.runtime.onMessage.removeListener(g[HANDLER] as never);

    const oldStop = g.__fasOzonStop;
    if (oldStop) oldStop();
    const ozonWatcher = createOzonWatcher();
    g.__fasOzonStop = ozonWatcher.stop;
    g.__fasOzonListingStop?.();
    const listingWatcher = createOzonListingWatcher();
    g.__fasOzonListingStop = listingWatcher.stop;
    g.__fasAliStop?.();
    const aliWatcher = createAliWatcher();
    g.__fasAliStop = aliWatcher.stop;
    g.__fasWbStop?.();
    const wbWatcher=createWbWatcher();
    g.__fasWbStop=wbWatcher.stop;
    g.__fasUaeStop?.();
    const uaeWatcher=createUaeListingWatcher();
    g.__fasUaeStop=uaeWatcher.stop;
    g.__fasFastStop?.();
    const fastWatcher=createFastListingWatcher();g.__fasFastStop=fastWatcher.stop;
    let busy = false;
    let running:{id:string;adapter:string;controller:AbortController;cancellable:boolean}|undefined;
    const ctx = (clear = false): Ctx => ({ url: new URL(location.href), doc: document, fetch: makeGated(clear), bgFetch, cache, pageCache });

    const onMessage = (raw: unknown, _sender: unknown, sendResponse: (r: unknown) => void) => {
      const msg = parseRuntimeMessage('content', raw);
      if (!msg || !authorizeRuntimeMessage('content',msg,_sender as {id?:string},browser.runtime.getURL('/'),browser.runtime.id)) return;

      if (msg.type === 'fas/ping') {
        sendResponse(true);
        return;
      }
      if(msg.type==='fas/run-status'){sendResponse({busy,runId:running?.id});return;}
      if(msg.type==='fas/cancel-run'){
        if(!running||running.id!==msg.runId||!running.cancellable){sendResponse(false);return;}
        running.controller.abort();sendResponse(true);return;
      }
      if(msg.type==='fas/page-context'){
        const market = detectMarketplace(location.href);
        let ozonListing = ozonListingType(location.href);
        let ozonListingCount: number | undefined;
        if (market === 'ozon' && !ozonSku(location.href)) {
          try {
            const scan = scanOzonListing(document, new URL(location.href), 200);
            if (scan.foundResults && scan.candidates.length) {
              ozonListing = scan.type ?? 'category';
              ozonListingCount = scan.candidates.length;
            } else if (ozonListing) {
              ozonListingCount = 0;
            }
          } catch { /* fallback to URL detection */ }
        }
        sendResponse({origin:location.origin,marketplace:market,ozonListing,ozonListingCount});
        return;
      }
      if(msg.type==='fas/price-read'){
        const nav=performance.getEntriesByType('navigation')[0] as (PerformanceNavigationTiming&{responseStatus?:number})|undefined;
        try{sendResponse(readWatchDocument(document,msg.url,location.href,nav?.responseStatus));}catch{sendResponse({error:'NO_PRICE'});}
        return;
      }
      if(msg.type==='fas/quick-commerce'){
        try{sendResponse(quickCommerceSnapshot(document,location.href,msg.kind,msg.lang==='ru'));}catch{sendResponse(null);}
        return;
      }
      if(msg.type==='fas/fast-probe'){void probeFastListing().then(sendResponse,()=>sendResponse(null));return true;}
      if(msg.type==='fas/fast-watch'){void fastWatcher.watch(msg.session).then(sendResponse,()=>sendResponse(false));return true;}
      if(msg.type==='fas/fast-flush'){void fastWatcher.flush().then(sendResponse,()=>sendResponse(false));return true;}
      if(msg.type==='fas/uae-read'){sendResponse(readUaePage(document,location.href));return;}
      if(msg.type==='fas/uae-listing-watch'){
        if(uaeListingMarket(location.href)!==msg.market&&!(msg.market==='lavka'&&uaeProductKey(location.href,'lavka'))){sendResponse(false);return;}
        uaeWatcher.watch(msg.sessionId,msg.market,msg.mode);sendResponse(true);return;
      }
      if(msg.type==='fas/uae-listing-stop'){uaeWatcher.stop();sendResponse(true);return;}
      if(msg.type==='fas/uae-fetch'){void fetchUaeProduct(msg.url,msg.market).then(sendResponse,()=>sendResponse({error:'FETCH_FAILED'}));return true;}
      if(msg.type==='fas/wb-read'){
        const key=wbPageKey(location.href);
        void readWbPage(msg.includeListing,msg.expand,msg.expected).then(r=>{
          if(msg.watchId&&key&&wbPageKey(location.href)===key)wbWatcher.watch(msg.watchId,msg.includeListing,r.capture);
          sendResponse(r);
        },()=>sendResponse({error:'DETAILS_MISSING'}));
        return true;
      }
      if(msg.type==='fas/wb-copy'){void copyWbPage(msg.format).then(sendResponse);return true;}
      if (msg.type === 'fas/ali-read') {
        const key=aliPageKey(location.href);
        void readAliPage(msg.includeListing,msg.loadStore).then(c=>{
          // A slow read for a previous SPA route must not replace the new watch.
          if(msg.watchId&&key&&aliPageKey(location.href)===key)aliWatcher.watch(msg.watchId,msg.includeListing,c);
          sendResponse(c);
        },()=>sendResponse(null));
        return true;
      }
      if(msg.type==='fas/ali-copy'){void copyAliPage(msg.format).then(sendResponse);return true;}
      if(msg.type==='fas/ali-fetch'){void fetchAliDocument(msg.url).then(sendResponse,()=>sendResponse({error:'AliExpress fetch failed'}));return true;}
      if(msg.type==='fas/ali-rendered-read'){sendResponse(readRenderedAliPage(msg.url));return;}
      if(msg.type==='fas/ali-details'){sendResponse(revealAliDetails());return;}
      if (msg.type === 'fas/ozon-read') {
        void waitForOzonProduct(msg.expand).then(p => { if (p && msg.watchId) ozonWatcher.watch(msg.watchId, p); sendResponse(p); }, () => sendResponse(null));
        return true;
      }
      if (msg.type === 'fas/ozon-rendered-read') {
        const nav=performance.getEntriesByType('navigation')[0] as (PerformanceNavigationTiming&{responseStatus?:number})|undefined;
        try{sendResponse(readRenderedOzonDetails(msg.url,nav?.responseStatus));}catch{sendResponse({error:'DETAILS_MISSING'});}
        return;
      }
      if (msg.type === 'fas/ozon-seller-read') {
        sendResponse(parseOzonSellerPage(document, new URL(location.href)));
        return;
      }
      if (msg.type === 'fas/ozon-copy') {
        void copyOzonProduct(msg.format).then(sendResponse);
        return true;
      }
      if (msg.type === 'fas/ozon-details') { sendResponse(revealOzonDetails()); return; }
      if (msg.type === 'fas/ozon-listing-watch') {
        if (!ozonListingType(location.href) && !scanOzonListing(document, new URL(location.href), 5).foundResults) { sendResponse(false); return; }
        listingWatcher.watch(msg.sessionId);
        sendResponse(true);
        return;
      }
      if (msg.type === 'fas/ozon-listing-stop') {
        listingWatcher.stop();
        sendResponse(true);
        return;
      }
      if (msg.type === 'fas/ozon-listing-fetch') {
        void fetchOzonListingProduct(msg.url).then(product => sendResponse({ product }),
          (e: unknown) => sendResponse({ error: String((e as Error).message ?? e),...(e instanceof RateLimitError?{status:e.status,retryAfterMs:e.retryAfterMs}:{}) }));
        return true;
      }
      if (msg.type === 'fas/detect') {
        const c = ctx();
        const a = pickAdapter(ADAPTERS, c, { fallback: msg.fallback });
        const m = a?.modes?.(c);
        sendResponse(
          a
            ? ({ id: a.id, label: label(a, c), kind: a.kind, title: (a.pageTitle?.(c) ?? document.title).trim(), paged: a.paged, hasComments: a.hasComments, modes: m?.list, defaultMode: m?.def } satisfies DetectResult)
            : null,
        );
        return;
      }
      if (msg.type !== 'fas/run') return;

      if (busy) {
        sendResponse({ ok: false, error: t(msg.opts.lang, 'e_busy') } satisfies RunResult);
        return;
      }
      const c=ctx(!!(msg.opts.resume||msg.opts.skip));
      const adapter=pickAdapter(ADAPTERS,c,{fallback:msg.fallback});
      if(!adapter){sendResponse({ok:false,unsupported:true,error:t(msg.opts.lang,'e_unsupported')} satisfies RunResult);return;}
      busy=true;
      const runId=Date.now().toString(36)+'-'+crypto.getRandomValues(new Uint32Array(2)).join('-');
      const controller=new AbortController();
      running={id:runId,adapter:adapter.id,controller,cancellable:supportsExportCancellation(adapter.id)};
      if(running.cancellable){c.signal=controller.signal;c.fetch=makeGated(!!(msg.opts.resume||msg.opts.skip),controller.signal);}
      const platform=(msg.mobile??isFirefoxAndroid(navigator.userAgent))?'android':'desktop';
      const phase=(p:TabPhase)=>browser.runtime.sendMessage({type:'fas/phase',phase:{...p,runId,adapter:adapter.id,site:label(adapter,c),platform,command:msg.action,forumCache:adapter.id==='4pda'&&!!msg.opts.forumCache}} satisfies Msg)
        .then(r=>r as true|false|{reason:'TOPIC_BUSY';tabId:number},()=>false);
      const detached=msg.detached===true&&msg.mobile===true;
      if(detached)sendResponse({ok:true,started:true} satisfies RunResult);
      (async (): Promise<RunResult> => {
        const toast = createToast({ site: label(adapter, c), lang: msg.opts.lang, theme: msg.theme });
        let last = 0;
        try {
          const admitted=await phase({kind:'run'});
          if(admitted!==true){
            if(typeof admitted==='object'&&admitted.reason==='TOPIC_BUSY')throw new ExportReadError('BUSY',msg.opts.lang==='ru'?'Эта тема 4PDA уже сохраняется во вкладке #'+admitted.tabId+'. Остановите ту задачу или дождитесь её завершения.':'This 4PDA topic is already being exported in tab #'+admitted.tabId+'.');
            throw new Error(msg.opts.lang==='ru'?'Фоновый обработчик не подтвердил запуск.':'Background did not acknowledge the export.');
          }
          c.signal?.throwIfAborted();
          const out = await runAdapter(
            adapter,
            c,
            msg.opts,
            p => {
              const now = Date.now();
              if (now - last < 200 && !p.pageError && (p.total <= 0 || p.done < p.total)) return;
              last = now;
              toast.update(p.done, p.total, p.waitMs,p.current);
              browser.runtime.sendMessage({ type: 'fas/progress', progress: p,runId } satisfies Msg).catch(() => {});
            },
            msg.template,
            msg.metaHeader,
            new Date(),
            msg.action === 'download',
          );
          c.signal?.throwIfAborted();
          // Delivery has started; cancellation cannot retract an already saved file.
          if(running)running.cancellable=false;
          const mobile=msg.mobile??isFirefoxAndroid(navigator.userAgent);
          const delivery=msg.action==='download'||mobile
            ? await deliverExport(msg.action==='copy'?out.text:out.archive??out.text,
              msg.action==='copy'?out.filename.replace(/\.zip$/i,'.'+msg.opts.format):out.filename,msg.opts.format,mobile)
            : {manualDownload:false};
          const {manualDownload,inboxId}=delivery;
          if (manualDownload) {
            // The archive was generated, but Android has not saved it yet.
            // A real, user-tappable link is now shown on the source page.
            await phase({kind:'ready',filename:out.filename,...(inboxId?{inboxId}:{})});
            toast.close();
          } else {
            await phase({ kind: 'done',warning:out.doc.warnings.length>0 });
            toast.done(out.filename);
          }
          if(msg.recordHistory&&!manualDownload){
            await browser.runtime.sendMessage({type:'fas/history-add',entry:{
              ts:Date.now(),title:out.doc.title,url:out.doc.url,site:out.doc.site,filename:out.filename,
              count:out.doc.kind==='repo'?(out.doc.files?.length??0):out.doc.kind==='list'?out.doc.items.filter(i=>i.level===0).length:out.doc.items.length,
              format:msg.opts.format,
            }} satisfies Msg).catch(()=>{});
          }
          return {
            ok: true,
            ...(manualDownload && { manualDownload: true }),
            ...(inboxId?{inboxId}:{}),
            ...(out.doc.warnings.length && { warnings: out.doc.warnings }),
            cacheStats: out.doc.cacheStats,
            site: out.doc.site,
            title: out.doc.title,
            url: out.doc.url,
            filename: out.filename,
            format: msg.opts.format,
            count: out.doc.kind === 'repo' ? (out.doc.files?.length ?? 0) : out.doc.kind === 'list' ? out.doc.items.filter(i => i.level === 0).length : out.doc.items.length,
            unit: out.doc.kind === 'repo' ? 'files' : (out.doc.kind === 'topic' || out.doc.kind === 'conversation') ? 'posts' : out.doc.kind === 'list' ? 'items' : 'comments',
            text: msg.action === 'copy'&&!manualDownload ? out.text : undefined,
          };
        } catch (e) {
          if(controller.signal.aborted){
            const cached=adapter.id==='4pda'&&!!msg.opts.forumCache;
            const text=msg.opts.lang==='ru'?(cached?'Остановлено. Загруженные страницы сохранены в доступном кэше.':'Экспорт остановлен. Файл не создан.'):(cached?'Stopped. Downloaded pages retained in available cache.':'Export stopped. No file was created.');
            toast.close();await phase({kind:'cancelled',text});
            return {ok:false,cancelled:true,error:text};
          }
          if (e instanceof PausedError) {
            toast.pause(e.message);
            await phase({ kind: 'paused', action: msg.action, done: e.done, total: e.total, skippable: e.skippable, text: e.message });
            return { ok: false, error: e.message, paused: { done: e.done, total: e.total, skippable: e.skippable } };
          }
          if (e instanceof RateLimitError) {
            const error = t(msg.opts.lang, 'w_paused', { site: label(adapter, c), status: e.status, done: 0, total: 0 });
            toast.pause(error);
            await phase({ kind: 'paused', action: msg.action, done: 0, total: 0, skippable: false, text: error,httpStatus:e.status });
            return { ok: false, error, paused: { done: 0, total: 0 } };
          }
          const error = (e as Error).message ?? String(e);
          toast.fail(error);
          await phase({kind:'failed',text:error,adapter:adapter.id,reason:e instanceof ExportReadError?e.code:e instanceof HttpError?'HTTP_ERROR':'FAILED',
            detail:e instanceof ExportReadError?e.detail:e instanceof HttpError?{httpStatus:e.status}:undefined,platform:(msg.mobile??isFirefoxAndroid(navigator.userAgent))?'android':'desktop'});
          return { ok: false, error };
        }
      })()
        .finally(()=>{busy=false;running=undefined;})
        .then(r=>{if(!detached)sendResponse(r);},()=>{
          const error=msg.opts.lang==='ru'?'Экспорт прерван':'Export interrupted';
          void phase({kind:'failed',text:error,adapter:adapter.id,reason:'FAILED'});
          if(!detached)sendResponse({ok:false,error});
        });
      return detached?undefined:true; // Android acknowledges before the popup is dismissed
    };
    g[HANDLER] = onMessage as never;
    browser.runtime.onMessage.addListener(onMessage as never);
  },
});

