import { getAliSession } from './aliexpress-session';
import { aliKind } from './aliexpress';
import { browser } from 'wxt/browser';
import { getOzonSession } from './ozon-session';
import { badgeCount, isOzonPage } from './badge-format';
export { badgeCount, badgeProgress, isOzonPage } from './badge-format';

/** One writer for the action badge, with tab-local overrides for non-Ozon exports. */
let queue: Promise<unknown> = Promise.resolve();
let recording = false;
let count = -1;
let ozonCount=-1,aliCount=-1;
let activeMode='';
const revisions = new Map<number, number>();
const enqueue = (fn: () => Promise<void>): Promise<void> => {
  const job = queue.then(fn);
  queue = job.catch(() => {});
  return job;
};
const clearTab = async (tabId: number) => {
  // Firefox requires explicit null to remove a tab-local override and inherit the global badge.
  // undefined is not a valid reset value and silently leaves older badges in some builds.
  // WXT's generated type incorrectly narrows text to string, although WebExtensions
  // explicitly accepts null to remove a tab-specific override.
  await browser.action.setBadgeText({ tabId, text: null as unknown as string }).catch(() => {});
};
export function syncRecordingBadge(sourceTabId?: number): Promise<void> {
  return enqueue(async () => {
    const [s,a] = await Promise.all([getOzonSession(),getAliSession()]);
    const o=s?.active?s.products.length:-1;
    const al=a?.active?a.products.length:-1;
    const mode=(o>=0?'ozon':'')+(al>=0?'ali':'');
    const active=!!mode;
    const next=active?Math.max(o,0)+Math.max(al,0):-1;
    if(mode===activeMode&&o===ozonCount&&al===aliCount&&sourceTabId==null)return;
    if(mode!==activeMode){
      // Remove stale per-tab export badges once at transition, not on every product.
      // Invalidate pending temporary-checkmark timers before clearing tab overrides.
      for (const tab of await browser.tabs.query({})) {
        if (tab.id == null) continue;
        revisions.set(tab.id, (revisions.get(tab.id) ?? 0) + 1);
        await clearTab(tab.id);
      }
    }
    recording = active;
    count = next;activeMode=mode;ozonCount=o;aliCount=al;
    if (active) {
      const label = badgeCount(next);
      await browser.action.setBadgeBackgroundColor({ color: '#b3261e' });
      await browser.action.setBadgeText({ text: label });
      await browser.action.setTitle({title:'Forum & Article Saver · '+(o>=0?'Ozon: '+o:'')+(o>=0&&al>=0?' · ':'')+(al>=0?'AliExpress: '+al:'')});
      // Zen/Firefox may retain per-tab action overrides. Explicitly set the
      // recording counter on matching tabs rather than relying on global fallback.
      // Use the exact source tab ID (same API path as the working copy checkmark).
      // Firefox/Zen can omit URLs from tabs.query without the global "tabs" permission.
      const ids = new Set<number>();
      if (sourceTabId != null) ids.add(sourceTabId);
      for (const tab of await browser.tabs.query({})) {
        if(tab.id!=null&&(o>=0&&isOzonPage(tab.url)||al>=0&&!!aliKind(tab.url)))ids.add(tab.id);
      }
      for (const tabId of ids) {
        try {
          await browser.action.setBadgeBackgroundColor({ tabId, color: '#b3261e' });
          const tab=await browser.tabs.get(tabId).catch(()=>undefined);
          const local=aliKind(tab?.url)?al:isOzonPage(tab?.url)?o:next;
          if(local>=0)await browser.action.setBadgeText({tabId,text:badgeCount(local)});
        } catch { /* tab may have closed while capture was running */ }
      }
    } else {
      await browser.action.setBadgeText({ text: '' });
      await browser.action.setTitle({ title: 'Forum & Article Saver' });
      // A tab may retain a recording-specific badge even after leaving Ozon.
      for (const tab of await browser.tabs.query({})) {
        if (tab.id != null) await clearTab(tab.id);
      }
    }
  });
}
export function installBadge() {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.ozonSession||changes.aliSession)) void syncRecordingBadge().catch(() => {});
  });
  browser.tabs.onRemoved.addListener(id => { revisions.delete(id); });
  // A new Ozon tab can appear after the recording count was last updated.
  browser.tabs.onUpdated.addListener((id, change, tab) => {
    if (recording && (change.url || change.status === 'complete') && (ozonCount>=0&&isOzonPage(tab.url)||aliCount>=0&&!!aliKind(tab.url))) {
      void enqueue(async () => {
        if (!recording) return;
        await browser.action.setBadgeBackgroundColor({ tabId: id, color: '#b3261e' }).catch(() => {});
        const n=aliKind(tab.url)?aliCount:ozonCount;
        if(n>=0)await browser.action.setBadgeText({tabId:id,text:badgeCount(n)}).catch(()=>{});
      }).catch(() => {});
    }
  });
  void syncRecordingBadge().catch(() => {});
}
export function setBadge(tabId: number, text: string, color: string, clearAfter = 0): Promise<void> {
  return enqueue(async () => {
    if (recording) {
      // Ozon tabs keep the global captured-products counter. Other sites are
      // allowed to show their own tab-local progress without hiding that counter.
      const tab = await browser.tabs.get(tabId).catch(() => undefined);
      if(!tab||ozonCount>=0&&isOzonPage(tab.url)||aliCount>=0&&!!aliKind(tab.url))return;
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
