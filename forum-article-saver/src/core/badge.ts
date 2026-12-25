import {fastKey} from './fast-listing';
import {readRecordingSummary} from './recording-repository';
import {isRecordingSignal} from './recording-signal';
import { wbKind } from './wildberries';
import { aliKind } from './aliexpress';
import { browser } from 'wxt/browser';
import {UAE_MARKETS,uaeMarketFromUrl,type UaeMarketId} from './uae-marketplaces';
import { getOzonSummary } from './ozon-session';
import { badgeCount, isOzonPage } from './badge-format';
import { matchSupportedSite } from './site-status';
import type { RecordingSummary, WorkOverview, FastCollections, FullCollections } from './messages';
export { badgeCount, badgeProgress, isOzonPage } from './badge-format';

type Market = 'ozon' | 'ali' | 'wb' | UaeMarketId;
export type ToolbarIconState = 'default' | 'idle' | 'active' | 'paused' | 'error';

const ICON_PATHS: Record<ToolbarIconState, Record<number, string>> = {
  default: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png' },
  idle: { 16: 'icons/idle-16.png', 32: 'icons/idle-32.png', 48: 'icons/idle-48.png' },
  active: { 16: 'icons/active-16.png', 32: 'icons/active-32.png', 48: 'icons/active-48.png' },
  paused: { 16: 'icons/paused-16.png', 32: 'icons/paused-32.png', 48: 'icons/paused-48.png' },
  error: { 16: 'icons/error-16.png', 32: 'icons/error-32.png', 48: 'icons/error-48.png' },
};

const extraMarkets=Object.keys(UAE_MARKETS) as UaeMarketId[];
const labels:Record<Market,string>={ozon:'Ozon',ali:'AliExpress',wb:'Wildberries',...Object.fromEntries(extraMarkets.map(m=>[m,UAE_MARKETS[m].label]))} as Record<Market,string>;
const marketOf=(url?:string):Market|undefined=>isOzonPage(url)?'ozon':aliKind(url)?'ali':wbKind(url)?'wb':uaeMarketFromUrl(url??'')??undefined;
let queue: Promise<unknown> = Promise.resolve();
let ozonCount=-1,aliCount=-1,wbCount=-1;
let initialized=false;
let ozonPaused=false,aliPaused=false,wbPaused=false;
const revisions = new Map<number, number>();
const recordingTabs = new Map<number,Market>();
const exportTabs = new Map<number,string>();
const tabIconStates = new Map<number, ToolbarIconState>();
let globalIconState: ToolbarIconState | null = null;
let sessions: WorkOverview['sessions']={ozon:null,ali:null,wb:null};
export const recordingSessions=()=>sessions;
let fastCollections:FastCollections={};
export const recordingFastCollections=()=>fastCollections;
let fullCollections:FullCollections={};
export const recordingFullCollections=()=>fullCollections;
const summary=(s:{active:boolean;lastError?:string|null}|null,count:number,paused:boolean,pending=0,failed=0):RecordingSummary|null=>
  s?{active:s.active,count,paused,error:!!s.lastError&&s.lastError!=='ANDROID_FOREGROUND_REQUIRED',pending,failed}:null;
const colorFor=(market:Market)=>{
  const state = sessions[market];
  if (state?.paused) return '#c47c15';
  if (state?.error) return '#b3261e';
  if (state?.active && (state.pending ?? 0) > 0) return '#0f8a5f';
  return '#0b7a6f';
};
const iconStateForMarket=(market:Market):ToolbarIconState=>{
  const state = sessions[market];
  if (state?.paused) return 'paused';
  if (state?.error) return 'error';
  return 'active';
};
function globalColor(){
  const active=(Object.keys(sessions) as Market[]).filter(m=>sessions[m]?.active);
  return active.some(m=>colorFor(m)==='#b3261e')?'#b3261e'
    :active.some(m=>colorFor(m)==='#c47c15')?'#c47c15'
    :active.some(m=>colorFor(m)==='#0f8a5f')?'#0f8a5f'
    :'#0b7a6f';
}
function globalIcon(): ToolbarIconState {
  const active = activeMarkets();
  if (!active.length) return 'default';
  if (active.some(m => sessions[m]?.error)) return 'error';
  if (active.some(m => sessions[m]?.paused)) return 'paused';
  return 'active';
}
async function applyIcon(state: ToolbarIconState, tabId?: number) {
  if (typeof browser.action?.setIcon !== 'function') return;
  if (tabId == null) {
    if (globalIconState === state) return;
    globalIconState = state;
    await browser.action.setIcon({ path: ICON_PATHS[state] }).catch(() => {});
    return;
  }
  if (tabIconStates.get(tabId) === state) return;
  tabIconStates.set(tabId, state);
  await browser.action.setIcon({ tabId, path: ICON_PATHS[state] }).catch(() => {});
}
async function applyBadgeTextColor(tabId?: number) {
  const action = browser.action as { setBadgeTextColor?: (details: { tabId?: number; color: string }) => Promise<void> };
  if (typeof action?.setBadgeTextColor !== 'function') return;
  await action.setBadgeTextColor(tabId == null ? { color: '#ffffff' } : { tabId, color: '#ffffff' }).catch(() => {});
}
async function paintSiteReaction(tabId: number, url?: string) {
  if (exportTabs.has(tabId)) return;
  const market = url ? marketOf(url) : recordingTabs.get(tabId);
  if (market && countFor(market) >= 0) {
    await applyIcon(iconStateForMarket(market), tabId);
    return;
  }
  if (url == null) return;
  const site = matchSupportedSite(url);
  await applyIcon(site ? 'default' : 'idle', tabId);
  const title = site ? `Forum & Article Saver · ${site.label}` : 'Forum & Article Saver';
  await browser.action.setTitle({ tabId, title }).catch(() => {});
}
const enqueue = (fn: () => Promise<void>): Promise<void> => {
  const job = queue.then(fn);
  queue = job.catch(() => {});
  return job;
};
const clearTab = async (tabId: number) => {
  // Firefox requires explicit null to remove tab-local override.
  await browser.action.setBadgeText({ tabId, text: null as unknown as string }).catch(() => {});
  // Firefox accepts null to restore the global colour; Chromium may reject it.
  try{await browser.action.setBadgeBackgroundColor({tabId,color:null as unknown as string});}catch{/* Chromium does not support null here. */}
};
const countFor=(market:Market|undefined)=>market&&sessions[market]?.active?sessions[market]!.count:-1;
const activeMarkets=()=> (Object.keys(sessions) as Market[]).filter(m=>sessions[m]?.active);
const badgeTextFor=(market:Market):string=>{
  const state = sessions[market];
  if (!state?.active) return '';
  if (state.count > 0) return badgeCount(state.count);
  if (state.error) return '!';
  if ((state.pending ?? 0) > 0) return '…';
  return '';
};
const globalBadgeText=(active:Market[]):string=>{
  if (!active.length) return '';
  const total = active.reduce((sum, m) => sum + Math.max(0, countFor(m)), 0);
  if (total > 0) return badgeCount(total);
  if (active.some(m => sessions[m]?.error)) return '!';
  if (active.some(m => (sessions[m]?.pending ?? 0) > 0)) return '…';
  return '';
};
const badgeSignature=()=>JSON.stringify(activeMarkets().map(m=>[m,countFor(m),sessions[m]?.pending??0,colorFor(m),badgeTextFor(m)]));
export const recordingCounts=()=>({ozon:ozonCount,ali:aliCount,wb:wbCount});
export const recordingPauses=()=>({ozon:ozonPaused,ali:aliPaused,wb:wbPaused});

async function paint(tabId:number,market:Market) {
  const count=countFor(market);
  if(count<0||exportTabs.has(tabId))return;
  if(recordingTabs.get(tabId)!==market){
    revisions.set(tabId,(revisions.get(tabId)??0)+1);
    await clearTab(tabId);
  }
  recordingTabs.set(tabId,market);
  const state = sessions[market];
  const statusSuffix = state?.paused ? ' · пауза' : state?.error ? ' · ошибка' : (state?.pending ?? 0) > 0 ? ' · сбор' : '';
  await applyIcon(iconStateForMarket(market), tabId);
  await applyBadgeTextColor(tabId);
  await browser.action.setBadgeBackgroundColor({tabId,color:colorFor(market)}).catch(()=>{});
  await browser.action.setBadgeText({tabId,text:badgeTextFor(market)}).catch(()=>{});
  await browser.action.setTitle({tabId,title:`Forum & Article Saver · ${labels[market]}: ${count}${statusSuffix}`}).catch(()=>{});
}
async function forget(tabId:number, url?: string) {
  if(!recordingTabs.delete(tabId)||exportTabs.has(tabId)){
    if (url !== undefined) await paintSiteReaction(tabId, url);
    return;
  }
  revisions.set(tabId,(revisions.get(tabId)??0)+1);
  await clearTab(tabId);
  if (url !== undefined) await paintSiteReaction(tabId, url);
  else await applyIcon(globalIcon(), tabId);
}
export function syncRecordingBadge(sourceTabId?:number,sourceMarket?:Market):Promise<void> {
  return enqueue(async()=>{
    const keys=[...extraMarkets.map(m=>'uaeSession:'+m),...(['ozon','ali','wb',...extraMarkets] as Market[]).map(fastKey)];
    const [s,a,w,entries]=await Promise.all([getOzonSummary().catch(()=>null),readRecordingSummary('aliSession'),readRecordingSummary('wbSession'),Promise.all(keys.map(async key=>[key,await readRecordingSummary(key)] as const))]);
    const extra=new Map(entries);
    const oc=s?.productCount??0,ac=a?.productCount??0,wc=w?.productCount??0;
    const o=s?.active?oc:-1;
    const al=a?.active?ac:-1;
    const wb=w?.active?wc:-1;
    const before=badgeSignature();
    wbPaused=!!(w?.active&&w.paused);
    ozonPaused=!!(s?.active&&(s.paused||(!s.listingEnabled&&s.listingStats?.phase==='paused'&&s.lastError)));
    aliPaused=!!(a?.active&&a.paused);
    sessions={ozon:summary(s,oc,ozonPaused,s?.listingStats?.queued??0,s?.listingStats?.failed??0),
      ali:summary(a,ac,aliPaused,a?.pending??0,a?.failed??0),
      wb:summary(w,wc,wbPaused,w?.pending??0,w?.failed??0)};
    const first=!initialized;
    for(const market of extraMarkets){
      const value=extra.get('uaeSession:'+market);
      sessions[market]=value?summary(value,value.productCount,!!value.paused,value.pending,value.failed):null;
    }
    const nextFull:FullCollections={};
    const remember=(market:Market,value:{id:string;productCount:number;totalProducts?:number;sellerCount?:number}|null|undefined)=>{
      const state=sessions[market];
      if(value&&state)nextFull[market]={...state,id:value.id,mode:'full',products:value.totalProducts??value.productCount,sellers:value.sellerCount??0};
    };
    remember('ozon',s);remember('ali',a);remember('wb',w);
    for(const market of extraMarkets)remember(market,extra.get('uaeSession:'+market));
    fullCollections=nextFull;
    const nextFast:FastCollections={};
    for(const market of ['ozon','ali','wb',...extraMarkets] as Market[]){
      const fast=extra.get(fastKey(market));
      if(!fast)continue;
      const value={id:fast.id,active:fast.active,count:fast.rowCount,paused:fast.paused,error:!!fast.lastError,pending:0,failed:0,mode:'listing_only' as const};
      nextFast[market]=value;
      if(fast.active||!sessions[market])sessions[market]=value;
    }
    // Preserve independent saved fast collections even when a full session
    // owns the marketplace's toolbar and controls.
    fastCollections=nextFast;
    if(!first&&before===badgeSignature()&&sourceTabId==null)return;
    initialized=true;
    ozonCount=o;aliCount=al;wbCount=wb;
    const active=activeMarkets();
    await applyIcon(globalIcon());
    await applyBadgeTextColor();
    await browser.action.setBadgeBackgroundColor({color:globalColor()}).catch(()=>{});
    await browser.action.setBadgeText({text:globalBadgeText(active)});
    await browser.action.setTitle({title:['Forum & Article Saver',...active.map(m=>labels[m]+': '+countFor(m))].join(' · ')});
    const tabs=await browser.tabs.query({});
    const present=new Set<number>();
    for(const tab of tabs){
      if(tab.id==null)continue;
      present.add(tab.id);
      if(exportTabs.has(tab.id))continue;
      const market=tab.url?marketOf(tab.url):recordingTabs.get(tab.id)??(tab.id===sourceTabId?sourceMarket:undefined);
      if(market&&countFor(market)>=0)await paint(tab.id,market);
      else if(first&&market&&!recordingTabs.has(tab.id)){
        await clearTab(tab.id);
        await paintSiteReaction(tab.id, tab.url);
      }
      else await forget(tab.id, tab.url);
    }
    if(sourceTabId!=null&&!present.has(sourceTabId)){
      const tab=await browser.tabs.get(sourceTabId).catch(()=>undefined);
      if(tab&&!exportTabs.has(sourceTabId)){
        const market=tab.url?marketOf(tab.url):sourceMarket??recordingTabs.get(sourceTabId);
        if(market&&countFor(market)>=0)await paint(sourceTabId,market);
        else await forget(sourceTabId, tab.url);
      }
    }
    // Never clear an unrelated tab's local progress on a recording transition.
  });
}
export function syncTabToolbar(tabId: number, url?: string): Promise<void> {
  return enqueue(async () => {
    if (exportTabs.has(tabId)) return;
    const market = url ? marketOf(url) : recordingTabs.get(tabId);
    if (market && countFor(market) >= 0) await paint(tabId, market);
    else await forget(tabId, url);
  });
}
export function installBadge() {
  browser.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&(changes.ozonStateV4||changes.aliSession||changes.wbSession||Object.keys(changes).some(k=>isRecordingSignal(k)||k.startsWith('uaeSession:')||k.startsWith('fastListing:'))))void syncRecordingBadge().catch(()=>{});
  });
  browser.tabs.onRemoved.addListener(id=>{revisions.delete(id);recordingTabs.delete(id);exportTabs.delete(id);tabIconStates.delete(id);});
  browser.tabs.onUpdated.addListener((id,change,tab)=>{
    if(change.url||change.status==='complete'){
      const url=change.url??tab.url;
      void syncTabToolbar(id, url).catch(()=>{});
    }
  });
  browser.tabs.onActivated?.addListener(({ tabId }) => {
    void browser.tabs.get(tabId).then(tab => syncTabToolbar(tabId, tab?.url)).catch(() => {});
  });
  void syncRecordingBadge().catch(()=>{});
}
const iconForBadgeColor = (color: string, text: string): ToolbarIconState => {
  const c = color.toLowerCase();
  if (text === '!' || c === '#b3261e' || c === '#c0392b' || c === '#dc2626') return 'error';
  if (c === '#c47c15' || c === '#d97706') return 'paused';
  return 'active';
};
export function setBadge(tabId:number,text:string,color:string,clearAfter=0):Promise<void>{
  return enqueue(async()=>{
    if(exportTabs.has(tabId))return;
    if(activeMarkets().length){
      const tab=await browser.tabs.get(tabId).catch(()=>undefined);
      if(!tab)return;
      const market=tab.url?marketOf(tab.url):recordingTabs.get(tabId);
      if(countFor(market)>=0)return;
    }
    const revision=(revisions.get(tabId)??0)+1;
    revisions.set(tabId,revision);
    try{
      await applyIcon(iconForBadgeColor(color, text), tabId);
      await applyBadgeTextColor(tabId);
      await browser.action.setBadgeBackgroundColor({tabId,color});
      await browser.action.setBadgeText({tabId,text});
      if(clearAfter)setTimeout(()=>{
        void enqueue(async()=>{
          if(revisions.get(tabId)===revision){
            await clearTab(tabId);
            const tab = await browser.tabs.get(tabId).catch(() => undefined);
            await paintSiteReaction(tabId, tab?.url);
          }
        }).catch(()=>{});
      },clearAfter);
    }catch{/* closed tab */}
  });
}

/** A tab-local export owns its badge until completion/dismissal, regardless of
 * marketplace sessions, missing tab URL permissions or transient copy marks. */
async function releaseExport(tabId:number,runId:string){
  if(exportTabs.get(tabId)!==runId)return;
  exportTabs.delete(tabId);
  revisions.set(tabId,(revisions.get(tabId)??0)+1);
  await clearTab(tabId);
  const tab=await browser.tabs.get(tabId).catch(()=>undefined);
  const market=marketOf(tab?.url);
  if(market&&countFor(market)>=0)await paint(tabId,market);
  else await paintSiteReaction(tabId, tab?.url);
}
export function clearExportBadge(tabId:number,runId:string):Promise<void>{
  return enqueue(()=>releaseExport(tabId,runId));
}
export function setExportBadge(tabId:number,runId:string,text:string,color:string,clearAfter=0):Promise<void>{
  return enqueue(async()=>{
    exportTabs.set(tabId,runId);recordingTabs.delete(tabId);
    const revision=(revisions.get(tabId)??0)+1;revisions.set(tabId,revision);
    try{
      await applyIcon(iconForBadgeColor(color, text), tabId);
      await applyBadgeTextColor(tabId);
      await browser.action.setBadgeBackgroundColor({tabId,color});
      await browser.action.setBadgeText({tabId,text});
      if(clearAfter)setTimeout(()=>void enqueue(async()=>{
        if(revisions.get(tabId)===revision)await releaseExport(tabId,runId);
      }).catch(()=>{}),clearAfter);
    }catch{/* closed tab */}
  });
}
