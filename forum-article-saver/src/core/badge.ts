import { browser } from 'wxt/browser';
import { getOzonSession } from './ozon-session';
import { badgeCount, isOzonPage } from './badge-format';
export { badgeCount, badgeProgress, isOzonPage } from './badge-format';

/** One writer for the action badge: recording takes precedence over tab-local export progress. */
export function badgeCount(n: number): string {
  return n > 9999 ? '9999+' : String(Math.max(0, Math.floor(n)));
}

export function isOzonPage(url?: string): boolean {
  try { const host = new URL(url ?? '').hostname.toLowerCase(); return host === 'ozon.ru' || host.endsWith('.ozon.ru'); }
  catch { return false; }
}

/** The badge is too small for a fraction; display a bounded completion percentage. */
export function badgeProgress(done: number, total: number): string {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return '…';
  return Math.min(100, Math.max(0, Math.floor((done / total) * 100))) + '%';
}
let queue: Promise<unknown> = Promise.resolve();
let recording = false;
let count = -1;
const revisions = new Map<number, number>();
const enqueue = (fn: () => Promise<void>): Promise<void> => {
  const job = queue.then(fn);
  queue = job.catch(() => {});
  return job;
};
const clearTab = async (tabId: number) => {
  // An omitted text removes the tab override so the global recording badge remains visible.
  await browser.action.setBadgeText({ tabId, text: undefined }).catch(() => {});
};
export function syncRecordingBadge(): Promise<void> {
  return enqueue(async () => {
    const s = await getOzonSession();
    const active = !!s?.active;
    const next = active ? s!.products.length : -1;
    if (active === recording && next === count) return;
    if (active !== recording) {
      // Remove stale per-tab export badges once at transition, not on every product.
      revisions.clear();
      for (const tab of await browser.tabs.query({})) if (tab.id != null) await clearTab(tab.id);
    }
    recording = active;
    count = next;
    if (active) {
      await browser.action.setBadgeBackgroundColor({ color: '#b3261e' });
      await browser.action.setBadgeText({ text: badgeCount(next) });
      await browser.action.setTitle({ title: 'Forum & Article Saver · Ozon: ' + next });
    } else {
      await browser.action.setBadgeText({ text: '' });
      await browser.action.setTitle({ title: 'Forum & Article Saver' });
    }
  });
}
export function installBadge() {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.ozonSession) void syncRecordingBadge().catch(() => {});
  });
  browser.tabs.onRemoved.addListener(id => { revisions.delete(id); });
  void syncRecordingBadge().catch(() => {});
}
export function setBadge(tabId: number, text: string, color: string, clearAfter = 0): Promise<void> {
  return enqueue(async () => {
    if (recording) {
      // Ozon tabs keep the global captured-products counter. Other sites are
      // allowed to show their own tab-local progress without hiding that counter.
      const tab = await browser.tabs.get(tabId).catch(() => undefined);
      if (!tab || isOzonPage(tab.url)) return;
    }
    const revision = (revisions.get(tabId) ?? 0) + 1;
    revisions.set(tabId, revision);
    try {
      await browser.action.setBadgeBackgroundColor({ tabId, color });
      await browser.action.setBadgeText({ tabId, text });
      if (clearAfter) setTimeout(() => {
        void enqueue(async () => {
          if (revisions.get(tabId) === revision) await clearTab(tabId);
        }).catch(() => {});
      }, clearAfter);
    } catch { /* tab closed or browser action unsupported */ }
  });
}
