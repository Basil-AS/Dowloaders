import {waitForRecovery} from './recovery-runtime';
import {fastKey,normalizeFastSession,type FastSession} from './fast-listing';
import { getWbSession } from './wildberries-session';
import { wbKind } from './wildberries';
import { getAliSession } from './aliexpress-session';
import { aliKind } from './aliexpress';
import { browser } from 'wxt/browser';
import {UAE_MARKETS,uaeMarketFromUrl,type UaeMarketId} from './uae-marketplaces';
import {normalizeUaeSession,type UaeSession} from './uae-session-model';
import { getOzonSession } from './ozon-session';
import { badgeCount, isOzonPage } from './badge-format';
import type { RecordingSummary, WorkOverview } from './messages';
export { badgeCount, badgeProgress, isOzonPage } from './badge-format';

type Market = 'ozon' | 'ali' | 'wb' | UaeMarketId;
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
let sessions: WorkOverview['sessions']={ozon:null,ali:null,wb:null};
export const recordingSessions=()=>sessions;
const summary=(s:{active:boolean;lastError?:string|null}|null,count:number,paused:boolean,pending=0,failed=0):RecordingSummary|null=>
  s?{active:s.active,count,paused,error:!!s.lastError&&s.lastError!=='ANDROID_FOREGROUND_REQUIRED',pending,failed}:null;
const colorFor=(market:Market)=>sessions[market]?.paused?'#c47c15':sessions[market]?.error?'#b3261e':'#0b7a6f';
function globalColor(){
  const active=(Object.keys(sessions) as Market[]).filter(m=>sessions[m]?.active);
  return active.some(m=>colorFor(m)==='#b3261e')?'#b3261e':active.some(m=>colorFor(m)==='#c47c15')?'#c47c15':'#0b7a6f';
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
const badgeSignature=()=>JSON.stringify(activeMarkets().map(m=>[m,countFor(m),colorFor(m)]));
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
  await browser.action.setBadgeBackgroundColor({tabId,color:colorFor(market)}).catch(()=>{});
  await browser.action.setBadgeText({tabId,text:badgeCount(count)}).catch(()=>{});
}
async function forget(tabId:number) {
  if(!recordingTabs.delete(tabId)||exportTabs.has(tabId))return;
  revisions.set(tabId,(revisions.get(tabId)??0)+1);
  await clearTab(tabId);
}
export function syncRecordingBadge(sourceTabId?:number,sourceMarket?:Market):Promise<void> {
  return enqueue(async()=>{
    await waitForRecovery();
    const [s,a,w,extra]=await Promise.all([getOzonSession(),getAliSession(),getWbSession(),browser.storage.local.get([...extraMarkets.map(m=>'uaeSession:'+m),...(['ozon','ali','wb',...extraMarkets] as Market[]).map(fastKey)])]);
    const oc=s?.products.length??0,ac=a?.products.filter(p=>p.source==='product').length??0,wc=w?.products.filter(p=>p.source==='product').length??0;
    const o=s?.active?oc:-1;
    const al=a?.active?ac:-1;
    const wb=w?.active?wc:-1;
    const before=badgeSignature();
    wbPaused=!!(w?.active&&w.paused);
    ozonPaused=!!(s?.active&&(s.paused||(!s.listingEnabled&&s.listingStats?.phase==='paused'&&s.lastError)));
    aliPaused=!!(a?.active&&a.paused);
    sessions={ozon:summary(s,oc,ozonPaused,s?.listingStats?.queued??0,s?.listingStats?.failed??0),
      ali:summary(a,ac,aliPaused,a?.tasks?.filter(t=>t.state==='pending').length??0,a?.tasks?.filter(t=>t.state==='failed').length??0),
      wb:summary(w,wc,wbPaused,w?.tasks?.filter(t=>t.state==='pending').length??0,w?.tasks?.filter(t=>t.state==='failed').length??0)};
    const first=!initialized;
    for(const market of extraMarkets){
      const raw=extra['uaeSession:'+market] as UaeSession|undefined;
      const value=raw?normalizeUaeSession(raw):undefined;
      sessions[market]=value?summary(value,value.products.filter(p=>p.source==='product').length,!!value.paused,value.tasks.filter(t=>t.state==='pending').length,value.tasks.filter(t=>t.state==='failed').length):null;
    }
    for(const market of ['ozon','ali','wb',...extraMarkets] as Market[]){
      const raw=extra[fastKey(market)] as FastSession|undefined;
      const fast=raw?normalizeFastSession(raw):undefined;
      if(fast&&(fast.active||!sessions[market]))sessions[market]={active:fast.active,count:fast.rows.length,paused:fast.paused,error:!!fast.lastError,pending:0,failed:0,mode:'listing_only'};
    }
    if(!first&&before===badgeSignature()&&sourceTabId==null)return;
    initialized=true;
    ozonCount=o;aliCount=al;wbCount=wb;
    const active=activeMarkets();
    await browser.action.setBadgeBackgroundColor({color:globalColor()}).catch(()=>{});
    await browser.action.setBadgeText({text:active.length?badgeCount(active.reduce((sum,m)=>sum+countFor(m),0)):''});
    await browser.action.setTitle({title:['Forum & Article Saver',...active.map(m=>labels[m]+': '+countFor(m))].join(' · ')});
    const tabs=await browser.tabs.query({});
    const present=new Set<number>();
    for(const tab of tabs){
      if(tab.id==null)continue;
      present.add(tab.id);
      if(exportTabs.has(tab.id))continue;
      const market=tab.url?marketOf(tab.url):recordingTabs.get(tab.id)??(tab.id===sourceTabId?sourceMarket:undefined);
      if(market&&countFor(market)>=0)await paint(tab.id,market);
      else if(first&&market&&!recordingTabs.has(tab.id))await clearTab(tab.id);
      else await forget(tab.id);
    }
    if(sourceTabId!=null&&!present.has(sourceTabId)){
      const tab=await browser.tabs.get(sourceTabId).catch(()=>undefined);
      if(tab&&!exportTabs.has(sourceTabId)){
        const market=tab.url?marketOf(tab.url):sourceMarket??recordingTabs.get(sourceTabId);
        if(market&&countFor(market)>=0)await paint(sourceTabId,market);
        else await forget(sourceTabId);
      }
    }
    // Never clear an unrelated tab's local progress on a recording transition.
  });
}
export function installBadge() {
  browser.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&(changes.ozonSession||changes.aliSession||changes.wbSession||Object.keys(changes).some(k=>k.startsWith('uaeSession:')||k.startsWith('fastListing:'))))void syncRecordingBadge().catch(()=>{});
  });
  browser.tabs.onRemoved.addListener(id=>{revisions.delete(id);recordingTabs.delete(id);exportTabs.delete(id);});
  browser.tabs.onUpdated.addListener((id,change,tab)=>{
    if(change.url||change.status==='complete'){
      const url=change.url??tab.url;
      const market=url?marketOf(url):recordingTabs.get(id);
      if(recordingTabs.has(id)||countFor(market)>=0)void enqueue(async()=>{
        if(market&&countFor(market)>=0)await paint(id,market);
        else await forget(id);
      }).catch(()=>{});
    }
  });
  void syncRecordingBadge().catch(()=>{});
}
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
      await browser.action.setBadgeBackgroundColor({tabId,color});
      await browser.action.setBadgeText({tabId,text});
      if(clearAfter)setTimeout(()=>{
        void enqueue(async()=>{
          if(revisions.get(tabId)===revision)await clearTab(tabId);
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
}
export function clearExportBadge(tabId:number,runId:string):Promise<void>{
  return enqueue(()=>releaseExport(tabId,runId));
}
export function setExportBadge(tabId:number,runId:string,text:string,color:string,clearAfter=0):Promise<void>{
  return enqueue(async()=>{
    exportTabs.set(tabId,runId);recordingTabs.delete(tabId);
    const revision=(revisions.get(tabId)??0)+1;revisions.set(tabId,revision);
    try{
      await browser.action.setBadgeBackgroundColor({tabId,color});
      await browser.action.setBadgeText({tabId,text});
      if(clearAfter)setTimeout(()=>void enqueue(async()=>{
        if(revisions.get(tabId)===revision)await releaseExport(tabId,runId);
      }).catch(()=>{}),clearAfter);
    }catch{/* closed tab */}
  });
}

