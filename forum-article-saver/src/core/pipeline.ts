import type { WatchRead } from './price-watch-reader';
import { androidRuntime } from './platform-runtime';
import type { WbReadResult } from './wildberries-content';
import type { AliCapture, AliFormat, AliFetchResult } from './aliexpress';
import type { OzonFormat, OzonProduct, OzonSeller } from './ozon';
import type { UaePageCapture } from './uae-marketplaces';
import { browser } from 'wxt/browser';
import { runPool } from './http';
import { createContentMessenger, InjectError } from './content-messaging';
import { CONTENT_FILE, type Action, type DetectResult, type PageContext, type Msg, type RunResult } from './messages';
import { loadSettings, toExtractOptions } from './settings';
import type { ExtractOptions, Settings } from './types';
import { resolveActiveWebTabId } from './tab-target';

/** Ping-проверка и внедрение без зависимости от текстов ошибок браузера. */
const send = createContentMessenger({
  sendMessage: (tabId, msg) => browser.tabs.sendMessage(tabId, msg, { frameId: 0 }),
  inject: tabId => browser.scripting.executeScript({ target: { tabId }, files: [CONTENT_FILE] }),
}, CONTENT_FILE).send;

export const readWatchProductTab=(tabId:number,url:string)=>send<WatchRead>(tabId,{type:'fas/price-read',url});
export const readQuickCommerceTab=(tabId:number,kind:import('./quick-commerce').QuickCommerceKind,lang:'ru'|'en')=>send<import('./quick-commerce').QuickCommerceResult|null>(tabId,{type:'fas/quick-commerce',kind,lang});
export const probeFastTab=(tabId:number)=>send<import('./fast-listing-content').FastProbe|null>(tabId,{type:'fas/fast-probe'});
export const watchFastTab=(tabId:number,s:Pick<import('./fast-listing').FastSession,'id'|'market'|'scopeHash'|'generation'>)=>send<boolean>(tabId,{type:'fas/fast-watch',session:{id:s.id,market:s.market,scopeHash:s.scopeHash,generation:s.generation}});
export const flushFastTab=(tabId:number)=>send<boolean>(tabId,{type:'fas/fast-flush'});
export const readUaeTab=(tabId:number)=>send<UaePageCapture|null>(tabId,{type:'fas/uae-read'});
export const watchUaeListingTab=(tabId:number,market:import('./uae-marketplaces').UaeMarketId,sessionId:string,mode?:import('./uae-session-model').UaeCaptureMode)=>send<boolean>(tabId,{type:'fas/uae-listing-watch',market,sessionId,mode});
export const fetchUaeTab=(tabId:number,market:import('./uae-marketplaces').UaeMarketId,url:string)=>send<import('./uae-listing-content').UaeFetchResult>(tabId,{type:'fas/uae-fetch',market,url});
export const readWbTab=(tabId:number,includeListing=true,watchId?:string,expand=false,expected?:string)=>send<WbReadResult>(tabId,{type:'fas/wb-read',includeListing,watchId,expand,expected});
export const copyWbTab=(tabId:number,format:AliFormat)=>send<{ok:boolean;error?:string}>(tabId,{type:'fas/wb-copy',format});
export const readAliTab = (tabId:number,includeListing=true,watchId?:string,loadStore=false) => send<AliCapture|null>(tabId,{type:'fas/ali-read',includeListing,watchId,loadStore});
export const copyAliTab = (tabId:number,format:AliFormat) => send<{ok:boolean;error?:string}>(tabId,{type:'fas/ali-copy',format});
export const fetchAliTab = (tabId:number,url:string) => send<AliFetchResult>(tabId,{type:'fas/ali-fetch',url});
export const readRenderedAliTab = (tabId:number,url:string) => send<AliFetchResult>(tabId,{type:'fas/ali-rendered-read',url});
export const revealAliDetails = (tabId:number) => send<boolean>(tabId,{type:'fas/ali-details'});

export const readOzonTab = (tabId: number, watchId?: string,expand=false) => send<OzonProduct | null>(tabId, { type: 'fas/ozon-read', watchId,expand });
export const readRenderedOzonTab = (tabId:number,url:string) => send<import('./ozon-rendered').OzonReadResult>(tabId,{type:'fas/ozon-rendered-read',url});
export const readOzonSellerTab = (tabId: number) => send<OzonSeller | null>(tabId, { type: 'fas/ozon-seller-read' });
export const copyOzonTab = (tabId: number, format: OzonFormat) => send<{ ok: boolean; error?: string }>(tabId, { type: 'fas/ozon-copy', format });
export const watchOzonListingTab = (tabId: number, sessionId: string) => send<boolean>(tabId, { type: 'fas/ozon-listing-watch', sessionId });
export const stopOzonListingTab = (tabId: number) => send<boolean>(tabId, { type: 'fas/ozon-listing-stop' });
export const fetchOzonListingTab = (tabId: number, url: string) =>
  send<{ product?: OzonProduct; error?: string; status?:number;retryAfterMs?:number|null }>(tabId, { type: 'fas/ozon-listing-fetch', url });
export const revealOzonDetails = (tabId: number) => send<boolean>(tabId, { type: 'fas/ozon-details' });

export const readPageContext=(tabId:number)=>send<PageContext>(tabId,{type:'fas/page-context'});
export const detect = (tabId: number, fallback = true) => send<DetectResult | null>(tabId, { type: 'fas/detect', fallback });

export async function runOnTab(tabId: number, action: Action, settings?: Settings, over: Partial<ExtractOptions> = {}, fallback?: boolean,detach=false): Promise<RunResult> {
  const s = settings ?? (await loadSettings());
  try {
    const mobile=await androidRuntime();
    const res = await send<RunResult>(tabId, {
      type: 'fas/run',
      action,
      opts: toExtractOptions(s, {...over,...(mobile?{concurrency:Math.min(over.concurrency??s.concurrency,2)}:{})}),
      mobile,detached:mobile&&detach,
      template: s.filenameTemplate,
      metaHeader: s.metaHeader,
      fallback: fallback ?? s.generic,
      theme: s.theme,
      recordHistory: s.history,
    });
    return res;
  } catch (e) {
    void browser.runtime.sendMessage({type:'fas/diagnostic',diagnostic:{site:'Export',stage:'messaging',code:e instanceof InjectError?'INJECT_FAILED':'MESSAGING',tabId,command:action}} satisfies Msg).catch(()=>{});
    return { ok: false, unsupported: e instanceof InjectError, error: (e as Error).message ?? String(e) };
  }
}

/** Все вкладки окна с известными площадками (универсальный разбор статей не используется). */
export async function saveAllTabs(settings: Settings, concurrency = 2): Promise<{ ok: number; total: number }> {
  // Orion может считать popup отдельным окном: ищем последнее окно браузера.
  const currentTabs = await browser.tabs.query({ currentWindow: true });
  const activeId = await resolveActiveWebTabId(filter => browser.tabs.query(filter));
  const active = currentTabs.find(t => t.id === activeId);
  const tabsInWindow = active ? currentTabs : await browser.tabs.query({ lastFocusedWindow: true });
  const tabs = tabsInWindow.filter(t => t.id != null && /^https?:/.test(t.url ?? ''));
  const results = await runPool(tabs, concurrency, tab => runOnTab(tab.id!, 'download', settings, {}, false));
  const supported = results.filter(r => !r.unsupported);
  return { ok: supported.filter(r => r.ok).length, total: supported.length };
}

