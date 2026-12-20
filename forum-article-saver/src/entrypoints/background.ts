import { githubRequest } from '../background/github-request';
import {installFastListingRecording} from '../core/fast-listing-session';
import { installExportInbox } from '../core/export-inbox-handler';
import { installWbRecording } from '../core/wildberries-session';
import { installUaeRecording } from '../core/uae-session';
import { wbKind } from '../core/wildberries';
import { clearDiagnostics, diagnosticSite, logDiagnostic, readDiagnostics } from '../core/diagnostics';
import { listWork } from '../core/active-work';
import { installPriceWatch } from "../background/price-watch";
import { getExchangeRates } from '../background/customs-rate';
import { installAliRecording } from '../core/aliexpress-session';
import { aliKind } from '../core/aliexpress';
import { installPageCache } from '../core/page-cache-handler';
import { initializeRecovery } from '../core/recovery-runtime';
import { browser } from 'wxt/browser';
import { copyAliTab, copyOzonTab, copyWbTab, runOnTab } from '../core/pipeline';
import { badgeCount, badgeProgress, installBadge, recordingCounts, recordingPauses, recordingSessions, recordingFastCollections, recordingFullCollections, setBadge, setExportBadge, clearExportBadge, syncRecordingBadge } from '../core/badge';
import { installOzonRecording } from '../core/ozon-session';
import { history, loadSettings } from '../core/settings';
import { resolveLang, t } from '../core/i18n';
import { HostGate } from '../core/gate';
import { acceptsExportPhase,canCancelExportPhase } from '../core/export-lifecycle';
import { resolveActiveWebTabId } from '../core/tab-target';
import type { BgFetchResult, GateReply, Msg, TabPhase, WorkOverview } from '../core/messages';
import { authorizeRuntimeMessage, parseRuntimeMessage } from '../core/runtime-rpc';

const MENU_ID = 'fas-save';

/** Фон ходит только на эти хосты: хост-права и токен GitHub есть только у него, страница их не видит. */
const PASS_HEADERS = ['accept', 'content-type', 'x-github-api-version'];
const KEEP_HEADERS = ['link', 'content-type', 'retry-after', 'x-ratelimit-remaining', 'x-ratelimit-reset'];

async function proxyFetch(m: Extract<Msg, { type: 'fas/fetch' }>,sender:Parameters<typeof githubRequest>[1]): Promise<BgFetchResult> {
  const request = githubRequest(m,sender);
  if (!request) return { status: 400, headers: {}, body: 'request not allowed' };
  const u=request.url;
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(m.headers ?? {})) if (typeof v==='string' && PASS_HEADERS.includes(k.toLowerCase())) headers[k.toLowerCase()] = v;
  if (request.body) headers['content-type']='application/json';
  const { ghToken } = (await browser.storage.local.get('ghToken')) as { ghToken?: string };
  if (ghToken) headers.Authorization = u.hostname === 'api.github.com' ? `Bearer ${ghToken}` : `token ${ghToken}`;
  try {
    const res = await fetch(u.href, { method: m.method === 'POST' ? 'POST' : m.method === 'HEAD' ? 'HEAD' : 'GET', headers, body: request.body, redirect: 'error', credentials: 'omit', cache: 'no-store' });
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
const diagnosticProgress=new Map<number,{at:number;stage?:string;failed?:number}>();
const lastProbe=new Map<number,number>();
let recentWebTab: { id: number; at: number } | null = null;
const store = (browser.storage as unknown as { session?: typeof browser.storage.local }).session;
const recoveryStartup = initializeRecovery();
const ready = (async () => {
  await recoveryStartup;
  try {
    const r = (await store?.get(['fasBans', 'fasPhases', 'fasRecentWebTab'])) as { fasBans?: ReturnType<HostGate['dump']>; fasPhases?: Record<string, TabPhase>; fasRecentWebTab?: { id: number; at: number } } | undefined;
    gate.load(r?.fasBans);
    if (r?.fasRecentWebTab && Date.now() - r.fasRecentWebTab.at < 10 * 60_000) recentWebTab = r.fasRecentWebTab;
    for (const [k, v] of Object.entries(r?.fasPhases ?? {})) phases.set(Number(k), v);
  } catch {
    /* storage.session недоступен — работаем из памяти */
  }
})();
let saving=false,dirty=false;
function persist(){
  if(!store)return;
  dirty=true;if(saving)return;saving=true;
  void (async()=>{
    try{
      while(dirty){dirty=false;await store.set({fasBans:gate.dump(),fasPhases:Object.fromEntries(phases),fasRecentWebTab:recentWebTab});}
    }catch{void logDiagnostic({site:'Extension',stage:'storage',code:'STORAGE_ERROR'});}
    finally{saving=false;if(dirty)persist();}
  })();
}
function forumTopicKey(url?:string):string|undefined{
  try{const u=new URL(url??''),topic=u.searchParams.get('showtopic');
    if(u.protocol==='https:'&&/(^|\.)4pda\.(to|ru)$/.test(u.hostname)&&/^\d+$/.test(topic??''))return u.origin+'|'+topic;
  }catch{/* no usable source URL */}
}
function paintPhase(id:number,p:TabPhase){
  const paint=(text:string,color:string,clearAfter=0)=>p.runId
    ?setExportBadge(id,p.runId,text,color,clearAfter):setBadge(id,text,color,clearAfter);
  if(p.kind==='run')return paint(p.total?badgeProgress(p.done??0,p.total):p.done?badgeCount(p.done):'…',p.failed?'#c47c15':'#0b7a6f');
  if(p.kind==='paused')return paint('Ⅱ','#c47c15');
  if(p.kind==='ready')return paint('↓','#2f7d32');
  if(p.kind==='done')return paint(p.warning?'!':'✓',p.warning?'#c47c15':'#2f7d32',4000);
  if(p.kind==='cancelled')return paint('■','#737373',4000);
  return paint('!','#b3261e',5000);
}
/** Only explicit proof of an idle/replaced receiver ends a persisted run.
 * A suspended Android tab or timed-out probe is not proof of failure. */
async function reconcilePhase(id:number):Promise<void>{
  const p=phases.get(id),now=Date.now();
  if(p?.kind!=='run'||now-(p.updatedAt??p.startedAt??0)<15000||now-(lastProbe.get(id)??0)<15000)return;
  lastProbe.set(id,now);
  let timer:ReturnType<typeof setTimeout>|undefined;
  const live=await Promise.race([
    browser.tabs.sendMessage(id,{type:'fas/run-status'} satisfies Msg,{frameId:0}).catch(()=>null) as Promise<{busy?:boolean;runId?:string}|null>,
    new Promise<null>(r=>{timer=setTimeout(()=>r(null),1500);})
  ]).finally(()=>clearTimeout(timer));
  if(!live||phases.get(id)!==p||live.busy!==false&&(!live.runId||live.runId===p.runId))return;
  const interrupted:TabPhase={...p,kind:'failed',reason:'INTERRUPTED',text:'Previous task interrupted / Предыдущая задача прервана',updatedAt:Date.now()};
  phases.set(id,interrupted);persist();void paintPhase(id,interrupted);
  void logDiagnostic({site:diagnosticSite(p.adapter),stage:'lifecycle',code:'INTERRUPTED',interruption:live.busy===false?'receiver-idle':'receiver-changed',tabId:id,taskId:p.runId,adapter:p.adapter,done:p.done,total:p.total});
}

async function saveTab(tabId: number | undefined) {
  if (tabId == null) return;
  await setBadge(tabId, '…', '#0b7a6f');
  const res = await runOnTab(tabId, 'download');
  if (!res.paused) await setBadge(tabId, res.manualDownload ? '↓' : res.ok ? '✓' : '!', res.manualDownload ? '#0b7a6f' : res.ok ? '#2f7d32' : '#b3261e', res.manualDownload ? 0 : 4000);
}

export default defineBackground(() => {
  installPriceWatch();
  installOzonRecording(id=>syncRecordingBadge(id,'ozon'));
  installAliRecording(id=>syncRecordingBadge(id,'ali'));
  installWbRecording(id=>syncRecordingBadge(id,'wb'));
  installUaeRecording();
  installFastListingRecording();
  installBadge();
  installPageCache(async(scope,owner)=>{
    await ready;
    return ![...phases.entries()].some(([id,p])=>id!==owner&&p.kind==='run'&&p.topicKey&&(!scope||scope.startsWith(p.topicKey+'|')));
  });
  void ready.then(()=>{for(const [id,p] of phases)if(p.kind==='run'||p.kind==='paused'||p.kind==='ready')void paintPhase(id,p);});
  installExportInbox();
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
      const copy=wbKind(tab?.url??tab?.pendingUrl)?copyWbTab:aliKind(tab?.url??tab?.pendingUrl)?copyAliTab:copyOzonTab;
      const r = await copy(tabId, s.format === 'json'||s.format==='toon' ? s.format : 'md').catch(() => ({ ok: false }));
      await setBadge(tabId, r.ok ? '✓' : '!', r.ok ? '#2f7d32' : '#b3261e', 4000);
      return;
    }
    void saveTab(tabId);
  });

  const drop = (id: number,interruption:'closed'|'discarded'|'loading') => {
    const phase=phases.get(id);
    const hadPhase = phases.delete(id);
    diagnosticProgress.delete(id);lastProbe.delete(id);
    if(phase?.kind==='run')void logDiagnostic({site:diagnosticSite(phase.adapter),stage:'lifecycle',code:'INTERRUPTED',interruption,adapter:phase.adapter,tabId:id,taskId:phase.runId,done:phase.done,total:phase.total});
    if(phase?.runId)void clearExportBadge(id,phase.runId).catch(()=>{});
    const wasRecent = recentWebTab?.id === id;
    if (wasRecent) recentWebTab = null;
    if (hadPhase || wasRecent) persist();
  };
  browser.tabs.onRemoved.addListener(id=>void ready.then(()=>drop(id,'closed')));
  browser.tabs.onUpdated.addListener((id, info) => {
    if (info.status === 'loading' || info.discarded) void ready.then(()=>drop(id,info.discarded?'discarded':'loading'));
    if (recentWebTab?.id === id && info.url && !/^https?:\/\//i.test(info.url)) {
      recentWebTab = null; persist();
    }
  });

  // прогресс из content-скрипта → бейдж иконки
  browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
    const msg=parseRuntimeMessage('background',raw);
    if(!msg||!authorizeRuntimeMessage('background',msg,sender,browser.runtime.getURL('/'),browser.runtime.id))return;
    if(msg.type==='fas/recovery-status'){
      if(!sender.url?.startsWith(browser.runtime.getURL('/')))return;
      void recoveryStartup.then(result=>sendResponse({result:result??null}),()=>sendResponse({result:null}));return true;
    }
    if(msg.type==='fas/exchange-rates'){
      if(!sender.url?.startsWith(browser.runtime.getURL('/')))return;
      void getExchangeRates(false,msg.currencies).then(rates=>sendResponse({rates}),()=>sendResponse({rates:null}));return true;
    }
    if(msg.type==='fas/progress'&&sender.tab?.id!=null&&sender.frameId===0){
      const id=sender.tab.id, p=msg.progress;
      void ready.then(()=>{
        const cur=phases.get(id);
        if(cur?.kind!=='run'||cur.runId!==msg.runId)return;
        const now=Date.now();
        phases.set(id,{...cur,done:p.done,total:p.total,current:p.current?.slice(0,160),stage:p.stage,page:p.page,failed:p.failed,pageError:p.pageError,httpStatus:p.httpStatus,updatedAt:now});
        const text=p.total>0?badgeProgress(p.done,p.total):p.done>0?badgeCount(p.done):'…';
        if(cur.runId)void setExportBadge(id,cur.runId,text,p.failed?'#c47c15':'#0b7a6f');
        else void setBadge(id,text,'#0b7a6f');
        const previous=diagnosticProgress.get(id);
        if(!previous||previous.stage!==p.stage||p.pageError||previous.failed!==p.failed||now-previous.at>=2000){
          persist();
          diagnosticProgress.set(id,{at:now,stage:p.stage,failed:p.failed});
          void logDiagnostic({site:diagnosticSite(cur.adapter),adapter:cur.adapter,stage:p.stage??'progress',tabId:id,taskId:cur.runId,code:p.pageError??'RUN',done:p.done,total:p.total,failed:p.failed,page:p.page,httpStatus:p.httpStatus,waitMs:p.waitMs});
        }
      });
    }
    if (msg.type === 'fas/gate') {
      void ready.then(() => {
        if (msg.clear) gate.clear(msg.host);
        const ban = gate.banned(msg.host);
        if(msg.clear)persist();
        const waitMs=ban||msg.checkOnly?0:gate.slot(msg.host);
        const id=sender.tab?.id,p=id==null?undefined:phases.get(id);
        if(ban&&p?.kind==='run')void logDiagnostic({site:diagnosticSite(p.adapter),stage:'gate',code:'RATE_LIMIT',adapter:p.adapter,tabId:id,taskId:p.runId,httpStatus:ban.status,waitMs:Math.max(0,ban.until-Date.now())});
        sendResponse({waitMs,ban} satisfies GateReply);
      });
      return true;
    }
    if (msg.type === 'fas/ban') {
      void ready.then(() => {
        const ban=gate.ban(msg.host, msg.status, msg.retryAfterMs);
        const id=sender.tab?.id,p=id==null?undefined:phases.get(id);
        if(p?.kind==='run')void logDiagnostic({site:diagnosticSite(p.adapter),stage:'gate',code:'RATE_LIMIT',adapter:p.adapter,tabId:id,taskId:p.runId,httpStatus:ban.status,waitMs:Math.max(0,ban.until-Date.now())});
        persist();
        sendResponse(true);
      });
      return true;
    }
    if(msg.type==='fas/phase'&&sender.tab?.id!=null&&sender.frameId===0){
      const id=sender.tab.id;
      void ready.then(()=>{
        const previous=phases.get(id);
        if(!acceptsExportPhase(previous,msg.phase)){sendResponse(false);return;}
        const now=Date.now();
        const topicKey=msg.phase.kind==='run'?(msg.phase.adapter==='4pda'&&msg.phase.forumCache?forumTopicKey(sender.url):undefined):previous?.topicKey;
        if(msg.phase.kind==='run'&&topicKey){
          const other=[...phases.entries()].find(([tab,p])=>tab!==id&&p.kind==='run'&&p.topicKey===topicKey);
          if(other){
            void logDiagnostic({site:'4PDA',stage:'control',code:'BUSY',tabId:id,taskId:msg.phase.runId,command:msg.phase.command});
            sendResponse({reason:'TOPIC_BUSY',tabId:other[0]});return;
          }
        }
        const phase={...msg.phase,site:msg.phase.site??previous?.site,topicKey,startedAt:msg.phase.kind==='run'?now:previous?.startedAt??now,updatedAt:now};
        if(phase.kind==='run'&&previous?.kind==='run'&&previous.runId!==phase.runId)void logDiagnostic({site:diagnosticSite(previous.adapter),stage:'lifecycle',code:'INTERRUPTED',interruption:'replaced',tabId:id,adapter:previous.adapter,taskId:previous.runId,done:previous.done,total:previous.total});
        if(phase.kind==='run'){diagnosticProgress.delete(id);lastProbe.delete(id);}
        void logDiagnostic({site:diagnosticSite(phase.adapter),stage:'phase',tabId:id,adapter:phase.adapter,taskId:phase.runId,platform:phase.platform,command:phase.command,
          ...(phase.kind!=='run'&&phase.startedAt?{durationMs:now-phase.startedAt}:{}),
          code:phase.kind==='run'?'RUN':phase.kind==='done'?(phase.warning?'WARNING':'DONE'):phase.kind==='cancelled'?'CANCELLED':phase.kind==='paused'?'PAUSED':phase.kind==='ready'?'READY':phase.reason??'FAILED',
          ...(phase.kind==='failed'?{layout:phase.detail?.layout,discovered:phase.detail?.discovered,httpStatus:phase.detail?.httpStatus}:phase.kind==='paused'?{httpStatus:phase.httpStatus}:{}),
          ...(previous?.kind==='run'?{done:previous.done,total:previous.total,failed:previous.failed,page:previous.page}:{})});
        phases.set(id,phase);
        void paintPhase(id,phase);
        persist();
        sendResponse(true);
      },()=>sendResponse(false));
      return true;
    }
    if(msg.type==='fas/diagnostic'){
      if(!sender.url?.startsWith(browser.runtime.getURL('/')))return;
      void logDiagnostic(msg.diagnostic).then(()=>sendResponse(true),()=>sendResponse(false));
      return true;
    }
    if(msg.type==='fas/debug-read'||msg.type==='fas/debug-clear'){
      if(!sender.url?.startsWith(browser.runtime.getURL('/')))return;
      void (msg.type==='fas/debug-read'?readDiagnostics():clearDiagnostics().then(()=>true)).then(sendResponse,()=>sendResponse(null));
      return true;
    }
    if(msg.type==='fas/work'||msg.type==='fas/work-clear'||msg.type==='fas/work-cancel'){
      if(!sender.url?.startsWith(browser.runtime.getURL('/')))return;
      void ready.then(async()=>{
        if(msg.type==='fas/work-cancel'){
          const phase=phases.get(msg.tabId);
          if(!phase||!canCancelExportPhase(phase)||phase.runId!==msg.runId)return {ok:false};
          const ok=await browser.tabs.sendMessage(msg.tabId,{type:'fas/cancel-run',runId:msg.runId} satisfies Msg,{frameId:0}).catch(()=>false);
          void logDiagnostic({site:diagnosticSite(phase.adapter),adapter:phase.adapter,stage:'control',command:'cancel',code:ok===true?'OK':'CONTROL_FAILED',tabId:msg.tabId,taskId:msg.runId});
          return {ok:ok===true};
        }
        // A persisted phase may outlive a closed/discarded document after a background restart.
        let changed=false;
        const open=await browser.tabs.query({}).catch(()=>null);
        if(open){
          const ids=new Map(open.filter(t=>t.id!=null).map(t=>[t.id!,t]));
          for(const [id,p] of phases){
            const tab=ids.get(id);
            if(!tab||tab.discarded){
              phases.delete(id);diagnosticProgress.delete(id);lastProbe.delete(id);changed=true;
              if(p.runId)void clearExportBadge(id,p.runId).catch(()=>{});
            }
          }
        }
        if(msg.type==='fas/work-clear'){
          for(const [id,p] of phases){
            if(p.kind==='run'||p.kind==='paused'||p.kind==='ready')continue;
            phases.delete(id);diagnosticProgress.delete(id);lastProbe.delete(id);changed=true;
            if(p.runId)void clearExportBadge(id,p.runId).catch(()=>{});
          }
        }
        if(changed)persist();
        for(const [id,p] of phases)if(p.kind==='run')void reconcilePhase(id).catch(()=>{});
        return {marketplace:listWork(),recordings:recordingCounts(),pauses:recordingPauses(),sessions:recordingSessions(),fastCollections:recordingFastCollections(),fullCollections:recordingFullCollections(),
          tabs:[...phases.entries()].map(([tabId,phase])=>({tabId,phase}))} satisfies WorkOverview;
      }).then(sendResponse,()=>sendResponse(null));
      return true;
    }
    if(msg.type==='fas/history-add'){
      if(sender.tab?.id==null||sender.frameId!==0)return;
      void history.add(msg.entry).then(()=>sendResponse(true),()=>sendResponse(false));
      return true;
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
      void ready.then(async()=>{await reconcilePhase(msg.tabId);sendResponse(phases.get(msg.tabId)??null);},()=>sendResponse(null));
      return true;
    }
    if (msg.type === 'fas/fetch') {
      void proxyFetch(msg,sender).then(sendResponse);
      return true; // ответ асинхронный
    }
  });
});
