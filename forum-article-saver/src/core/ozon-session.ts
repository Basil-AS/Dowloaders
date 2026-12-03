import { browser } from 'wxt/browser';
import { mergeOzonProduct, ozonSku, type OzonProduct } from './ozon';
import { readOzonTab } from './pipeline';

export interface OzonSession {
  id: string;
  active: boolean;
  startedAt: string;
  stoppedAt: string | null;
  products: OzonProduct[];
  lastError: string | null;
}

export async function getOzonSession(): Promise<OzonSession | null> {
  const r = await browser.storage.local.get('ozonSession');
  return (r.ozonSession as OzonSession | undefined) ?? null;
}
export function upsertOzonProduct(list: OzonProduct[], product: OzonProduct): OzonProduct[] {
  const unique = new Map<string, OzonProduct>();
  for (const p of [...list, product]) unique.set(p.sku, mergeOzonProduct(unique.get(p.sku), p));
  return [...unique.values()];
}
export function installOzonRecording(refreshBadge: (tabId?: number) => Promise<void>) {
  let queue: Promise<unknown> = Promise.resolve();
  let stopping = false;
  const jobs = new Map<string, Promise<void>>();
  const serialize = <T>(fn: () => Promise<T>): Promise<T> => {
    const job = queue.then(fn);
    queue = job.catch(() => {});
    return job;
  };
  const write = (s: OzonSession) => browser.storage.local.set({ ozonSession: s });
  const put = (id: string, product: OzonProduct, tabId?: number) => serialize(async () => {
    const s = await getOzonSession();
    if (!s?.active || s.id !== id) return false;
    await write({ ...s, products: upsertOzonProduct(s.products, product), lastError: null });
    // Capture event provides a verified real tab ID; do not rely solely on
    // tabs.query() returning URLs or on storage.onChanged timing in Firefox.
    await refreshBadge(tabId).catch(() => {});
    return true;
  });
  const fail = (id: string, error: unknown) => serialize(async () => {
    const s = await getOzonSession();
    if (s?.active && s.id === id) await write({ ...s, lastError: String(error).slice(0, 400) });
  });
  const capture = async (tabId: number | undefined, force = false): Promise<void> => {
    if (tabId === undefined || (stopping && !force)) return;
    const s = await getOzonSession();
    if (!s?.active) return;
    const tab = await browser.tabs.get(tabId).catch(() => undefined);
    const sku = ozonSku(tab?.url);
    if (!sku || (!force && tab?.status === 'loading')) return;
    const key = s.id + ':' + tabId + ':' + sku;
    const pending = jobs.get(key);
    if (pending) return pending;
    const job = (async () => {
      try {
        const p = await readOzonTab(tabId, s.id);
        const current = await browser.tabs.get(tabId).catch(() => undefined);
        if (p?.sku === sku && ozonSku(current?.url) === sku) await put(s.id, p, tabId);
        else if (ozonSku(current?.url) === sku) await fail(s.id, 'Ozon: product ' + sku + ' not detected');
      } catch (e) { await fail(s.id, e).catch(() => {}); }
    })();
    jobs.set(key, job);
    try { await job; } finally { jobs.delete(key); }
  };
  const launch = (id: number) => void capture(id).catch(() => {});
  browser.tabs.onUpdated.addListener((id, change, tab) => {
    if (change.status === 'complete' || (change.url && tab.status === 'complete')) launch(id);
  });
  browser.tabs.onActivated.addListener(({ tabId }) => launch(tabId));

  browser.runtime.onMessage.addListener((raw: unknown, sender, reply) => {
    const m = raw as { type?: string; sessionId?: string; product?: OzonProduct; tabId?: number; replace?: boolean };
    if (m.type === 'fas/ozon-observed') {
      // Only a top-level Ozon content script, on the matching card, can update the recording.
      const product = m.product;
      if (!m.sessionId || !product || sender.frameId !== 0 || !sender.tab || ozonSku(sender.url) !== product.sku || ozonSku(product.url) !== product.sku) { reply(false); return; }
      void put(m.sessionId, product, sender.tab.id).then(reply, e => { void fail(m.sessionId!, e).catch(() => {}); reply(false); });
      return true;
    }
    if (!['fas/ozon-start', 'fas/ozon-stop', 'fas/ozon-add', 'fas/ozon-clear'].includes(m.type ?? '')) return;
    if (!sender.url?.startsWith(browser.runtime.getURL('/'))) { reply({ error: 'Forbidden' }); return; }
    const run = async () => {
      if (m.type === 'fas/ozon-start') {
        if (stopping) throw new Error('Recording is stopping');
        await serialize(async () => {
          const old = await getOzonSession();
          if (old?.active) return;
          if (old?.products.length && !m.replace) throw new Error('Previous recording contains products; export it or confirm replacement');
          await write({ id: crypto.randomUUID(), active: true, startedAt: new Date().toISOString(), stoppedAt: null, products: [], lastError: null });
        });
        await capture(m.tabId, true);
        await refreshBadge(m.tabId).catch(() => {});
      } else if (m.type === 'fas/ozon-clear') {
        await serialize(async () => {
          const s = await getOzonSession();
          if (s?.active) throw new Error('Stop recording before clearing');
          await browser.storage.local.remove('ozonSession');
        });
      } else if (m.type === 'fas/ozon-add') {
        await capture(m.tabId, true);
      } else {
        if (stopping) throw new Error('Recording is stopping');
        stopping = true;
        try {
          await capture(m.tabId, true);
          await Promise.allSettled([...jobs.values()]);
          await serialize(async () => {
            const s = await getOzonSession();
            if (s?.active) await write({ ...s, active: false, stoppedAt: new Date().toISOString() });
          });
        } finally { stopping = false; }
      }
      return { session: await getOzonSession() };
    };
    void run().then(reply, e => reply({ error: (e as Error).message }));
    return true;
  });
}
