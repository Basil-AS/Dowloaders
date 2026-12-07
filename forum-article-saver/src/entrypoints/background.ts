import { installPriceWatch } from "../background/price-watch";
import { installAliRecording } from '../core/aliexpress-session';
import { aliKind } from '../core/aliexpress';
import { installPageCache } from '../core/page-cache-handler';
import { browser } from 'wxt/browser';
import { copyAliTab, copyOzonTab, runOnTab } from '../core/pipeline';
import { badgeProgress, installBadge, setBadge, syncRecordingBadge } from '../core/badge';
import { installOzonRecording } from '../core/ozon-session';
import { loadSettings } from '../core/settings';
import { resolveLang, t } from '../core/i18n';
import { HostGate } from '../core/gate';
import { resolveActiveWebTabId } from '../core/tab-target';
import type { BgFetchResult, GateReply, Msg, TabPhase } from '../core/messages';

const MENU_ID = 'fas-save';

/** Фон ходит только на эти хосты: хост-права и токен GitHub есть только у него, страница их не видит. */
const GH_HOSTS = new Set(['api.github.com', 'raw.githubusercontent.com']);
const PASS_HEADERS = ['accept', 'content-type', 'x-github-api-version'];
const KEEP_HEADERS = ['link', 'content-type', 'retry-after', 'x-ratelimit-remaining', 'x-ratelimit-reset'];

async function proxyFetch(m: Extract<Msg, { type: 'fas/fetch' }>): Promise<BgFetchResult> {
  let u: URL;
  try {
    u = new URL(m.url);
  } catch {
    return { status: 400, headers: {}, body: 'bad url' };
  }
  if (u.protocol !== 'https:' || !GH_HOSTS.has(u.hostname)) return { status: 400, headers: {}, body: 'host not allowed' };
  // записывающий запрос только один — GraphQL (чтение обсуждений); токен пользователя не должен годиться ни для чего другого
  if (m.method === 'POST' && !(u.hostname === 'api.github.com' && u.pathname === '/graphql')) return { status: 400, headers: {}, body: 'method not allowed' };
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(m.headers ?? {})) if (PASS_HEADERS.includes(k.toLowerCase())) headers[k] = v;
  const { ghToken } = (await browser.storage.local.get('ghToken')) as { ghToken?: string };
  if (ghToken) headers.Authorization = u.hostname === 'api.github.com' ? `Bearer ${ghToken}` : `token ${ghToken}`;
  try {
    const res = await fetch(u.href, { method: m.method === 'POST' ? 'POST' : m.method === 'HEAD' ? 'HEAD' : 'GET', headers, body: m.method === 'POST' ? m.body : undefined, credentials: 'omit', cache: 'no-store' });
    const out: Record<string, string> = {};
    for (const k of KEEP_HEADERS) {
      const v = res.headers.get(k);
      if (v != null) out[k] = v;
    }
    return { status: res.status, headers: out, body: await res.text() };
  } catch (e) {
    return { status: 599, headers: {}, body: (e as Error).message };
  }
}

/** Общие для всех вкладок: очередь запросов и бан по сайту; переживает сон фона через storage.session. */
const gate = new HostGate();
const phases = new Map<number, TabPhase>();
let recentWebTab: { id: number; at: number } | null = null;
const store = (browser.storage as unknown as { session?: typeof browser.storage.local }).session;
const ready = (async () => {
  try {
    const r = (await store?.get(['fasBans', 'fasPhases'])) as { fasBans?: ReturnType<HostGate['dump']>; fasPhases?: Record<string, TabPhase>; fasRecentWebTab?: { id: number; at: number } } | undefined;
    gate.load(r?.fasBans);
    if (r?.fasRecentWebTab && Date.now() - r.fasRecentWebTab.at < 10 * 60_000) recentWebTab = r.fasRecentWebTab;
    for (const [k, v] of Object.entries(r?.fasPhases ?? {})) phases.set(Number(k), v);
  } catch {
    /* storage.session недоступен — работаем из памяти */
  }
})();
const persist = () => void store?.set({ fasBans: gate.dump(), fasPhases: Object.fromEntries(phases), fasRecentWebTab: recentWebTab }).catch(() => {});

async function saveTab(tabId: number | undefined) {
  if (tabId == null) return;
  await setBadge(tabId, '…', '#0b7a6f');
  const res = await runOnTab(tabId, 'download');
  if (!res.paused) await setBadge(tabId, res.manualDownload ? '↓' : res.ok ? '✓' : '!', res.manualDownload ? '#0b7a6f' : res.ok ? '#2f7d32' : '#b3261e', res.manualDownload ? 0 : 4000);
}

export default defineBackground(() => {
  installPriceWatch();
  installOzonRecording(syncRecordingBadge);
  installAliRecording(syncRecordingBadge);
  installBadge();
  installPageCache();
  const createMenu = async () => {
    const s = await loadSettings();
    if (!browser.contextMenus) return; // Firefox для Android: контекстного меню расширений нет
    await browser.contextMenus.removeAll();
    browser.contextMenus.create({ id: MENU_ID, title: t(resolveLang(s.lang), 'menu'), contexts: ['page', 'action'] });
  };
  // Firefox Android can show the extension popup in its own tab.
  // Remember the tab the user visited immediately before opening the popup,
  // but never persist its URL, page content, or account details.
  browser.tabs.onActivated.addListener(info => {
    void ready.then(async () => {
      try {
        const tab = await browser.tabs.get(info.tabId);
        const url = tab.url ?? tab.pendingUrl;
        if (url && !/^https?:\/\//i.test(url)) return;
        // Tabs without a known URL can still be activeTab-granted on action
        // invocation; keep their ID only, and validate on popup resolution.
        if (!url && /Forum & Article Saver/i.test(tab.title ?? '')) return;
        recentWebTab = { id: info.tabId, at: Date.now() };
        persist();
      } catch { /* No tab metadata permission; never invent a tab ID. */ }
    });
  });
  browser.runtime.onInstalled.addListener(createMenu);
  browser.runtime.onStartup.addListener(createMenu);

  browser.contextMenus?.onClicked.addListener((info, tab) => {
    if (info.menuItemId === MENU_ID) void saveTab(tab?.id);
  });

  browser.commands?.onCommand.addListener(async cmd => {
    if (cmd !== 'save-page' && cmd !== 'ozon-copy') return;
    const tabId = await resolveActiveWebTabId(filter => browser.tabs.query(filter));
    if (cmd === 'ozon-copy') {
      if (tabId == null) return;
      const s = await loadSettings();
      const tab = await browser.tabs.get(tabId).catch(()=>undefined);
      const copy=aliKind(tab?.url??tab?.pendingUrl)?copyAliTab:copyOzonTab;
      const r = await copy(tabId, s.format === 'json' ? 'json' : 'md').catch(() => ({ ok: false }));
      await setBadge(tabId, r.ok ? '✓' : '!', r.ok ? '#2f7d32' : '#b3261e', 4000);
      return;
    }
    void saveTab(tabId);
  });

  const drop = (id: number) => {
    const hadPhase = phases.delete(id);
    const wasRecent = recentWebTab?.id === id;
    if (wasRecent) recentWebTab = null;
    if (hadPhase || wasRecent) persist();
  };
  browser.tabs.onRemoved.addListener(drop);
  browser.tabs.onUpdated.addListener((id, info) => {
    if (info.status === 'loading' && phases.delete(id)) persist();
    if (recentWebTab?.id === id && info.url && !/^https?:\/\//i.test(info.url)) {
      recentWebTab = null; persist();
    }
  });

  // прогресс из content-скрипта → бейдж иконки
  browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
    const msg = raw as Msg;
    if (msg.type === 'fas/progress' && sender.tab?.id != null && msg.progress.total) {
      const cur = phases.get(sender.tab.id);
      if (!cur || cur.kind === 'run') phases.set(sender.tab.id, { kind: 'run', done: msg.progress.done, total: msg.progress.total });
      void setBadge(sender.tab.id, badgeProgress(msg.progress.done, msg.progress.total), '#0b7a6f');
    }
    if (msg.type === 'fas/gate') {
      void ready.then(() => {
        if (msg.clear) gate.clear(msg.host);
        const ban = gate.banned(msg.host);
        persist();
        sendResponse({ waitMs: ban ? 0 : gate.slot(msg.host), ban } satisfies GateReply);
      });
      return true;
    }
    if (msg.type === 'fas/ban') {
      void ready.then(() => {
        gate.ban(msg.host, msg.status, msg.retryAfterMs);
        persist();
        sendResponse(true);
      });
      return true;
    }
    if (msg.type === 'fas/phase' && sender.tab?.id != null) {
      if (msg.phase.kind === 'done') {
        phases.delete(sender.tab.id);
        void setBadge(sender.tab.id, '✓', '#2f7d32', 4000);
      }
      else {
        phases.set(sender.tab.id, msg.phase);
        if (msg.phase.kind === 'paused') void setBadge(sender.tab.id, 'Ⅱ', '#c47c15');
        if (msg.phase.kind === 'ready') void setBadge(sender.tab.id, '↓', '#0b7a6f');
        if (msg.phase.kind === 'failed') void setBadge(sender.tab.id, '!', '#b3261e', 5000);
      }
      persist();
    }
    if (msg.type === 'fas/recent-web-tab') {
      void ready.then(async () => {
        if (!recentWebTab || Date.now() - recentWebTab.at > 10 * 60_000) {
          sendResponse(null);
          return;
        }
        try {
          const tab = await browser.tabs.get(recentWebTab.id);
          const url = tab.url ?? tab.pendingUrl;
          sendResponse(url && !/^https?:\/\//i.test(url)
            ? null : { id: recentWebTab.id, ...(url ? { url } : {}) });
        } catch { sendResponse(null); }
      });
      return true;
    }
    if (msg.type === 'fas/state') {
      void ready.then(() => sendResponse(phases.get(msg.tabId) ?? null));
      return true;
    }
    if (msg.type === 'fas/fetch') {
      void proxyFetch(msg).then(sendResponse);
      return true; // ответ асинхронный
    }
  });
});
