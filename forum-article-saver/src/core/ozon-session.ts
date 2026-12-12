import { isPriceHelperTab } from './price-helper-tabs';
import { androidRuntime } from './platform-runtime';
import { collectionMode,mergeMobileOzon,type OzonMobileCandidate,type QueueMode } from './mobile-queue';
import { controlDiagnostic, logDiagnostic } from './diagnostics';
import { withWork } from './active-work';
import { browser } from 'wxt/browser';
import { ozonSku, type OzonProduct, type OzonSeller } from './ozon';
import { ozonListingType, safeOzonListingUrl, type OzonListingCandidate, type OzonListingType } from './ozon-listing';
import { upsertOzonProduct } from './ozon-session-model';
import { DEFAULT_SETTINGS, loadSettings } from './settings';
import type { OzonOptions } from './types';
export { upsertOzonProduct } from './ozon-session-model';
import { fetchOzonListingTab, readOzonSellerTab, readOzonTab, stopOzonListingTab, watchOzonListingTab } from './pipeline';

export interface OzonSession {
  id: string;
  active: boolean;
  startedAt: string;
  stoppedAt: string | null;
  products: OzonProduct[];
  /** Public merchant profiles captured from opened Ozon seller pages. */
  sellers?: OzonSeller[];
  lastError: string | null;
  /** Backward compatible: earlier recordings have no listingEnabled property. */
  listingEnabled?: boolean;
  mobileMode?:QueueMode;
  mobileCandidates?:OzonMobileCandidate[];
  listingStats?: { attempted: number; added: number; failed: number; discovered?: number; queued?: number; foundResults?: boolean; phase?: 'waiting' | 'scanning' | 'collecting' | 'paused' | 'limit'; lastError?: string };
}

export async function getOzonSession(): Promise<OzonSession | null> {
  const r = await browser.storage.local.get('ozonSession');
  return (r.ozonSession as OzonSession | undefined) ?? null;
}

type ListingJob = {
  sessionId: string; tabId: number; sku: string; url: string;
  listingType: OzonListingType; listingUrl: string; position: number;
};

/** Settings live in sync storage; imported values are clamped by sanitizeSettings. */
const ozonOptions = async (): Promise<OzonOptions> => (await loadSettings().catch(() => DEFAULT_SETTINGS)).ozon;

export function installOzonRecording(refreshBadge: (tabId?: number) => Promise<void>) {
  let writeQueue: Promise<unknown> = Promise.resolve();
  let stopping = false;
  const jobs = new Map<string, Promise<void>>();
  const watchedListings = new Map<number, string>();
  const pendingListings: ListingJob[] = [];
  const scanStates = new Map<number,string>();
  const seenListings = new Set<string>();
  let draining = false;
  let drainingJob: Promise<void> | null = null;
  let nextRequestAt = 0;
  let consecutiveFailures = 0;
  const updateListingProgress = (id: string, patch: Partial<NonNullable<OzonSession['listingStats']>>) => serialize(async () => {
    const s = await getOzonSession();
    if (!s?.active || s.id !== id) return;
    const previous = s.listingStats;
    if (previous && Object.entries(patch).every(([key, value]) => previous[key as keyof typeof previous] === value)) return;
    await write({ ...s, listingStats: { attempted: 0, added: 0, failed: 0, ...previous, ...patch } });
  });

  const serialize = <T>(fn: () => Promise<T>): Promise<T> => {
    const job = writeQueue.then(fn);
    writeQueue = job.catch(() => {});
    return job;
  };
  const write = (s: OzonSession) => browser.storage.local.set({ ozonSession: s });
  const put = (id: string, product: OzonProduct, tabId?: number) => serialize(async () => {
    const s = await getOzonSession();
    if (!s?.active || s.id !== id || (product.captureSource?.kind === 'listing' && !s.listingEnabled)) return false;
    const products = upsertOzonProduct(s.products, product);
    const mobileCandidates=s.mobileCandidates?.filter(c=>c.sku!==product.sku);
    if (products !== s.products || s.lastError !== null || mobileCandidates?.length!==s.mobileCandidates?.length) {
      const wasAdded = products.length > s.products.length && product.captureSource?.kind === 'listing';
      const listingStats = wasAdded
        ? { ...s.listingStats, attempted: s.listingStats?.attempted ?? 0, added: (s.listingStats?.added ?? 0) + 1, failed: s.listingStats?.failed ?? 0 }
        : s.listingStats;
      await write({...s,products,mobileCandidates,listingStats:mobileCandidates?{attempted:0,added:0,failed:0,...listingStats,queued:mobileCandidates.length}:listingStats,lastError:null});
      await refreshBadge(tabId).catch(() => {});
    }
    return true;
  });
  const putSeller = (id: string, seller: OzonSeller): Promise<void> => serialize(async () => {
    const s = await getOzonSession();
    if (!s?.active || s.id !== id || !seller.url) return;
    const before = s.sellers ?? [];
    const index = before.findIndex(x => x.url === seller.url || (x.sellerId && seller.sellerId && x.sellerId === seller.sellerId));
    const next = index < 0 ? [...before,seller] : before.map((x,i) => i === index ? {
      ...x, ...Object.fromEntries(Object.entries(seller).filter(([,v]) => v !== null && v !== undefined && v !== '')),
    } as OzonSeller : x);
    if (JSON.stringify(next) !== JSON.stringify(before)) await write({ ...s, sellers: next });
  });
  const fail = (id: string, error: unknown) => serialize(async () => {
    const s = await getOzonSession();
    if (s?.active && s.id === id) await write({ ...s, lastError: String(error).slice(0, 400) });
  });

  const clearPending = () => {
    pendingListings.length = 0;
    seenListings.clear();
    scanStates.clear();
    watchedListings.clear();
  };

  const drainListing = async () => {
    if (draining) return;
    draining = true;
    try {
      while (pendingListings.length) {
        const job = pendingListings.shift()!;
        const s = await getOzonSession();
        if (s?.active && s.id === job.sessionId) await updateListingProgress(job.sessionId, { queued: pendingListings.length, phase: 'collecting' });
        if (!s?.active || !s.listingEnabled || s.id !== job.sessionId||collectionMode(await androidRuntime(),s.mobileMode)==='guided') continue;
        const tab = await browser.tabs.get(job.tabId).catch(() => undefined);
        if (!tab?.url || safeOzonListingUrl(tab.url) !== job.listingUrl) {
          seenListings.delete(job.sessionId + ':' + job.sku);
          continue;
        }
        const allowed = await serialize(async () => {
          const latest = await getOzonSession();
          if (!latest?.active || !latest.listingEnabled || latest.id !== job.sessionId) return false;
          const attempted = latest.listingStats?.attempted ?? 0;
          await write({
            ...latest,
            listingStats: { ...latest.listingStats, attempted: attempted + 1, added: latest.listingStats?.added ?? 0, failed: latest.listingStats?.failed ?? 0 },
          });
          return true;
        });
        if (!allowed) continue;
        const wait = nextRequestAt - Date.now();
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
        nextRequestAt = Date.now() + (await ozonOptions()).requestIntervalMs;
        try {
          const latest=await getOzonSession();
          const source=await browser.tabs.get(job.tabId).catch(()=>undefined);
          if(stopping||!latest?.active||!latest.listingEnabled||latest.id!==job.sessionId||collectionMode(await androidRuntime(),latest.mobileMode)==='guided'||safeOzonListingUrl(source?.url??'')!==job.listingUrl)continue;
          await logDiagnostic({site:'Ozon',stage:'request',code:'RUN',item:job.sku,tabId:job.tabId,taskId:job.sessionId});
          const res = await withWork({site:'Ozon',tabId:job.tabId,kind:'product',item:job.sku,position:job.position},
            ()=>fetchOzonListingTab(job.tabId,job.url));
          if (!res?.product || res.product.sku !== job.sku) throw new Error(res?.error ?? 'Ozon detail was not available');
          // Navigation during fetch must not write a stale listing's product.
          const current = await browser.tabs.get(job.tabId).catch(() => undefined);
          if (safeOzonListingUrl(current?.url ?? '') !== job.listingUrl) continue;
          await logDiagnostic({site:'Ozon',stage:'queue-result',code:'OK',item:job.sku,tabId:job.tabId,taskId:job.sessionId});
          consecutiveFailures = 0;
          await put(job.sessionId, {
            ...res.product,
            captureSource: {
              kind: 'listing', listingType: job.listingType, listingUrl: job.listingUrl,
              position: job.position, observedAt: new Date().toISOString(),
            },
          }, job.tabId);
        } catch (e) {
          const msg = String((e as Error).message ?? e).slice(0, 180);
          const rateLimited = /\b(?:HTTP\s*)?(?:403|429)\b/.test(msg);
          if(!rateLimited&&await androidRuntime()){
            await serialize(async()=>{const latest=await getOzonSession();if(!latest?.active||latest.id!==job.sessionId)return;
              const merged=mergeMobileOzon(latest.mobileCandidates??[],[job,...pendingListings],latest.products.map(p=>p.sku));
              await write({...latest,mobileMode:'guided',mobileCandidates:merged.candidates,lastError:'ANDROID_FOREGROUND_REQUIRED',listingStats:{attempted:0,added:0,failed:0,...latest.listingStats,queued:merged.candidates.length,phase:'waiting'}});});
            pendingListings.length=0;break;
          }
          await logDiagnostic({site:'Ozon',stage:'queue-result',code:rateLimited?'BLOCKED':'FAILED',item:job.sku,tabId:job.tabId,taskId:job.sessionId});
          consecutiveFailures++;
          const halted = rateLimited || consecutiveFailures >= (await ozonOptions()).failureLimit;
          await serialize(async () => {
            const latest = await getOzonSession();
            if (!latest?.active || latest.id !== job.sessionId) return;
            await write({
              ...latest,
              listingEnabled: halted ? false : latest.listingEnabled,
              lastError: halted
                ? (rateLimited ? 'Ozon ограничил запросы: сбор выдачи приостановлен' : 'Повторные ошибки (' + consecutiveFailures + '): сбор выдачи приостановлен')
                : latest.lastError,
              listingStats: {
                ...latest.listingStats,
                phase: halted ? 'paused' : 'collecting',
                attempted: latest.listingStats?.attempted ?? 0,
                added: latest.listingStats?.added ?? 0,
                failed: (latest.listingStats?.failed ?? 0) + 1,
                lastError: msg,
              },
            });
          });
          if (halted) { pendingListings.length = 0; break; }
        }
      }
    } finally {
      draining = false;
      const s = await getOzonSession();
      if (s?.active && s.listingEnabled) await updateListingProgress(s.id, {
        queued: pendingListings.length,
        phase: 'waiting',
      });
    }
  };

  // A new batch can arrive while the previous drain awaits its final storage write.
  const startDrain = () => {
    if (drainingJob || stopping || !pendingListings.length) return;
    const task = drainListing();
    drainingJob = task;
    void task.then(() => {
      drainingJob = null;
      startDrain();
    }, () => {
      drainingJob = null;
      void logDiagnostic({site:'Ozon',stage:'queue-result',code:'STORAGE_ERROR'});
    });
  };

  const capture = async (tabId: number | undefined, force = false): Promise<void> => {
    if (tabId === undefined || isPriceHelperTab(tabId) || (stopping && !force)) return;
    const s = await getOzonSession();
    if (!s?.active) return;
    const tab = await browser.tabs.get(tabId).catch(() => undefined);
    if (!tab?.url || (!force && tab.status === 'loading')) return;
    const listingUrl = safeOzonListingUrl(tab.url);
    if (listingUrl) {
      // A store overview has unique public reputation facts that do not
      // appear in individual product documents. Capture it even when
      // automatic listing-product collection is turned off.
      if (ozonListingType(tab.url) === 'seller') {
        try {
          const seller = await withWork({site:'Ozon',tabId,kind:'store',item:''},()=>readOzonSellerTab(tabId));
          const current = await browser.tabs.get(tabId).catch(() => undefined);
          if (seller?.url && safeOzonListingUrl(current?.url ?? '') === listingUrl) await putSeller(s.id,seller);
        } catch { /* Seller profile can be incomplete or unavailable. */ }
      }
      if (!s.listingEnabled) return;
      const key = s.id + ':' + listingUrl;
      if (watchedListings.get(tabId) === key) return;
      try {
        if (!await watchOzonListingTab(tabId, s.id)) throw new Error('Ozon: listing unavailable');
        watchedListings.set(tabId, key);
      } catch (e) { void logDiagnostic({site:'Ozon',stage:'messaging',code:'MESSAGING',tabId,taskId:s.id});await fail(s.id, e).catch(() => {}); }
      return;
    }
    const sku = ozonSku(tab.url);
    if (!sku) return;
    const key = s.id + ':' + tabId + ':' + sku;
    const pending = jobs.get(key);
    if (pending) return pending;
    const job = (async () => {
      try {
        const p = await withWork({site:'Ozon',tabId,kind:'product',item:sku},()=>readOzonTab(tabId,s.id));
        const current = await browser.tabs.get(tabId).catch(() => undefined);
        if (p?.sku === sku && ozonSku(current?.url) === sku){await put(s.id, p, tabId);void logDiagnostic({site:'Ozon',stage:'capture',code:'OK',item:sku,tabId,taskId:s.id});}
        else if (ozonSku(current?.url) === sku){void logDiagnostic({site:'Ozon',stage:'capture',code:'DETAILS_MISSING',item:sku,tabId,taskId:s.id});await fail(s.id, 'Ozon: product ' + sku + ' not detected');}
        else void logDiagnostic({site:'Ozon',stage:'capture',code:'NAVIGATED',item:sku,tabId,taskId:s.id});
      } catch (e) { void logDiagnostic({site:'Ozon',stage:'messaging',code:'MESSAGING',item:sku,tabId,taskId:s.id});await fail(s.id, e).catch(() => {}); }
    })();
    jobs.set(key, job);
    try { await job; } finally { jobs.delete(key); }
  };
  const scanOpenListings = async () => {
    const tabs = await browser.tabs.query({});
    for (const tab of tabs) if (tab.id != null && ozonListingType(tab.url)) {
      void capture(tab.id, true).catch(() => {});
    }
  };
  const launch = (id: number) => void capture(id).catch(() => {});
  browser.tabs.onUpdated.addListener((id, change, tab) => {
    if (change.url || change.status === 'loading') watchedListings.delete(id);
    if (change.status === 'complete' || (change.url && tab.status === 'complete')) launch(id);
  });
  browser.tabs.onActivated.addListener(({ tabId }) => launch(tabId));
  browser.tabs.onRemoved.addListener(id => {
    watchedListings.delete(id);
    scanStates.delete(id);
    for (let i = pendingListings.length - 1; i >= 0; i--) {
      if (pendingListings[i]!.tabId === id) {
        const [job] = pendingListings.splice(i, 1);
        if (job) seenListings.delete(job.sessionId + ':' + job.sku);
      }
    }
  });

  browser.runtime.onMessage.addListener((raw: unknown, sender, reply) => {
    const m = raw as {
      type?: string; sessionId?: string; product?: OzonProduct; tabId?: number;
      replace?: boolean; enabled?: boolean; sourceUrl?: string;mobileMode?:QueueMode;
      candidates?: OzonListingCandidate[]; foundResults?: boolean; candidateCount?: number; hasCandidates?: boolean;
    };
    if (m.type === 'fas/ozon-health') {
      reply(true);
      return;
    }
    if (m.type === 'fas/ozon-observed') {
      const product = m.product;
      if (!m.sessionId || !product || sender.frameId !== 0 || !sender.tab || sender.tab.id==null || isPriceHelperTab(sender.tab.id) || ozonSku(sender.url) !== product.sku || ozonSku(product.url) !== product.sku) {
        reply(false); return;
      }
      void put(m.sessionId, product, sender.tab.id).then(reply, e => {
        void fail(m.sessionId!, e).catch(() => {}); reply(false);
      });
      return true;
    }
    if (m.type === 'fas/ozon-listing-scan-status') {
      const source = safeOzonListingUrl(sender.url ?? '');
      if (!source || source !== safeOzonListingUrl(m.sourceUrl ?? '') || sender.frameId !== 0 || sender.tab?.id==null || isPriceHelperTab(sender.tab.id)) { reply({ ok: false }); return; }
      void (async () => {
        const s = await getOzonSession();
        if (!s?.active || !s.listingEnabled || s.id !== m.sessionId) return { ok: false };
        const discovered = Math.max(s.listingStats?.discovered ?? 0, Math.min(10000, Math.max(0, Math.trunc(m.candidateCount ?? 0))));
        const guided = s.mobileMode==='guided' && await androidRuntime();
        const active = !guided && (pendingListings.length > 0 || draining);
        const phase = active ? 'collecting' : 'waiting';
        const tabId = sender.tab!.id!;
        const state = [s.id, m.foundResults, m.candidateCount, m.hasCandidates].join(':');
        if (scanStates.get(tabId) !== state) {
          scanStates.set(tabId,state);
          void logDiagnostic({site:'Ozon',stage:'discover',taskId:s.id,tabId,discovered:m.candidateCount,
            code:!m.foundResults?'DETAILS_MISSING':m.hasCandidates?'RUN':'WAIT'});
        }
        await updateListingProgress(s.id, { discovered, foundResults: !!m.foundResults, phase,
          ...(!guided && {queued:pendingListings.length}) });
        if (!guided) startDrain();
        return { ok: true };
      })().then(reply, () => reply({ ok: false }));
      return true;
    }
    if (m.type === 'fas/ozon-listing-candidates') {
      const source = safeOzonListingUrl(sender.url ?? '');
      if (!source || source !== safeOzonListingUrl(m.sourceUrl ?? '') || sender.frameId !== 0 || sender.tab?.id == null || isPriceHelperTab(sender.tab.id) || !Array.isArray(m.candidates)) {
        reply({ ok: false }); return;
      }
      const tabId = sender.tab.id;
      const kind = ozonListingType(source)!;
      void (async () => {
        const s = await getOzonSession();
        if (!s?.active || !s.listingEnabled || s.id !== m.sessionId) return { ok: false };
        const tab = await browser.tabs.get(tabId).catch(() => undefined);
        if (!tab?.url || safeOzonListingUrl(tab.url) !== source) return { ok: false };
        if(await androidRuntime()){
          // Persist candidates in both mobile modes before acknowledging the
          // content observer. Switching modes or process death cannot lose them.
          const guided=collectionMode(true,s.mobileMode)==='guided';
          const durable=await serialize(async()=>{
            const current=await getOzonSession();if(!current?.active||!current.listingEnabled||current.id!==s.id)return {ok:false,acceptedSkus:[] as string[]};
            const clean=m.candidates!.filter(c=>{try{return new URL(c.url).origin===new URL(source).origin;}catch{return false;}});
            const merged=mergeMobileOzon(current.mobileCandidates??[],clean,current.products.map(p=>p.sku));
            await write({...current,mobileCandidates:merged.candidates,listingStats:{attempted:0,added:0,failed:0,...current.listingStats,queued:merged.candidates.length,discovered:Math.max(current.listingStats?.discovered??0,merged.candidates.length+current.products.length),phase:'waiting'}});
            return {ok:true,acceptedSkus:merged.acceptedSkus};
          });
          if(guided||!durable.ok)return durable;
        }
        const options = await ozonOptions();
        const queued = new Set(pendingListings.map(x => x.sessionId + ':' + x.sku));
        const recorded = new Set(s.products.map(p => p.sku));
        const acceptedSkus: string[] = [];
        for (const c of m.candidates!.slice(0, options.batchSize)) {
          if (pendingListings.length >= options.queueLimit) break;
          if (!c || !Number.isSafeInteger(c.position) || c.position < 1 || c.position > 10000) continue;
          if (typeof c.sku !== 'string' || typeof c.url !== 'string' || ozonSku(c.url) !== c.sku || new URL(c.url).origin !== new URL(source).origin) continue;
          const key = s.id + ':' + c.sku;
          if (seenListings.has(key) || queued.has(key) || recorded.has(c.sku)) {
            acceptedSkus.push(c.sku);
            continue;
          }
          seenListings.add(key);
          acceptedSkus.push(c.sku);
          pendingListings.push({ sessionId: s.id, tabId, sku: c.sku, url: c.url, listingType: kind, listingUrl: source, position: c.position });
          queued.add(key);
        }
        await updateListingProgress(s.id, { discovered: Math.max(s.listingStats?.discovered ?? 0, seenListings.size), queued: pendingListings.length, phase: pendingListings.length || draining ? 'collecting' : 'waiting' });
        startDrain();
        return { ok: true, acceptedSkus };
      })().then(reply, e => reply({ ok: false, error: String(e) }));
      return true;
    }
    if (!['fas/ozon-start', 'fas/ozon-stop', 'fas/ozon-add', 'fas/ozon-clear', 'fas/ozon-listing-mode', 'fas/ozon-listing-rescan','fas/ozon-mode','fas/ozon-resume'].includes(m.type ?? '')) return;
    if (!sender.url?.startsWith(browser.runtime.getURL('/'))) { reply({ error: 'Forbidden' }); return; }
    const run = async () => {
      if (m.type === 'fas/ozon-start') {
        if (stopping) throw new Error('Recording is stopping');
        await serialize(async () => {
          const old = await getOzonSession();
          if (old?.active) return;
          if ((old?.products.length || old?.sellers?.length || old?.mobileCandidates?.length) && !m.replace) throw new Error('Previous recording contains saved data; export it or confirm replacement');
          clearPending();
          consecutiveFailures = 0;
          nextRequestAt = 0;
          await write({
            id: crypto.randomUUID(), active: true, startedAt: new Date().toISOString(), stoppedAt: null,
            products: [], sellers: [], lastError: null, listingEnabled: !!m.enabled,mobileMode:m.mobileMode==='auto'?'auto':'guided',
            listingStats: { attempted: 0, added: 0, failed: 0, discovered: 0, queued: 0, phase: m.enabled ? 'scanning' : 'paused' }, 
          });
        });
        await capture(m.tabId, true);
        await scanOpenListings();
        await refreshBadge(m.tabId).catch(() => {});
      }else if(m.type==='fas/ozon-mode'){
        await serialize(async()=>{const s=await getOzonSession();if(!s?.active)return;const mode=m.mobileMode==='auto'?'auto':'guided';
          const moved=mode==='guided'?mergeMobileOzon(s.mobileCandidates??[],pendingListings,s.products.map(p=>p.sku)).candidates:s.mobileCandidates;
          await write({...s,mobileMode:mode,mobileCandidates:moved});});
        pendingListings.length=0;seenListings.clear();watchedListings.clear();await capture(m.tabId,true);
      }else if(m.type==='fas/ozon-resume'){
        await serialize(async()=>{const s=await getOzonSession();if(s&&!s.active&&s.mobileCandidates?.length)await write({...s,active:true,stoppedAt:null,listingEnabled:true,mobileMode:'guided'});});await capture(m.tabId,true);
      } else if (m.type === 'fas/ozon-listing-mode') {
        await serialize(async () => {
          const s = await getOzonSession();
          if (!s?.active) throw new Error('Start recording first');
          await write({ ...s, listingEnabled: !!m.enabled, listingStats: { attempted: 0, added: 0, failed: 0, ...s.listingStats, phase: m.enabled ? 'scanning' : 'paused', queued: m.enabled ? pendingListings.length : 0 } });
        });
        if (m.enabled) { consecutiveFailures = 0; await capture(m.tabId, true); await scanOpenListings(); }
        else {
          pendingListings.length = 0;
          watchedListings.clear();
          const tabs = await browser.tabs.query({});
          for (const tab of tabs) if (tab.id != null && ozonListingType(tab.url)) void stopOzonListingTab(tab.id).catch(() => {});
        }
      } else if (m.type === 'fas/ozon-listing-rescan') {
        const s = await getOzonSession();
        if (!s?.active || !s.listingEnabled) throw new Error('Enable listing collection first');
        if (m.tabId != null) {
          watchedListings.delete(m.tabId);
          scanStates.delete(m.tabId);
        }
        // Retry failed discoveries as well; persisted products are still deduplicated.
        if (!drainingJob) seenListings.clear();
        consecutiveFailures = 0;
        await updateListingProgress(s.id, { phase: 'scanning' });
        await capture(m.tabId, true);
      } else if (m.type === 'fas/ozon-clear') {
        await serialize(async () => {
          const s = await getOzonSession();
          if (s?.active) throw new Error('Stop recording before clearing');
          clearPending();
          await browser.storage.local.remove('ozonSession');
        });
      } else if (m.type === 'fas/ozon-add') {
        await capture(m.tabId, true);
      } else {
        if (stopping) throw new Error('Recording is stopping');
        stopping = true;
        pendingListings.length = 0;
        try {
          // Finish or fail the one in-flight request before exporting the session.
          // Already queued links are cancelled; no post-export writes are allowed.
          await drainingJob?.catch(() => {});
          await capture(m.tabId, true);
          await Promise.allSettled([...jobs.values()]);
          await serialize(async () => {
            const s = await getOzonSession();
            if (s?.active) await write({ ...s, active: false, listingEnabled: false, stoppedAt: new Date().toISOString() });
          });
          watchedListings.clear();
        } finally { stopping = false; }
      }
      return { session: await getOzonSession() };
    };
    void controlDiagnostic('Ozon',m.type,null,m.tabId);
    void run().then(r=>{void controlDiagnostic('Ozon',m.type,true,m.tabId,r.session?.id);reply(r);},e=>{void controlDiagnostic('Ozon',m.type,false,m.tabId);reply({error:String((e as Error).message??e)});});
    return true;
  });
}
