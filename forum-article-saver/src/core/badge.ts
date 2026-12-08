import { getWbSession } from './wildberries-session';
import { wbKind } from './wildberries';
import { getAliSession } from './aliexpress-session';
import { aliKind } from './aliexpress';
import { browser } from 'wxt/browser';
import { getOzonSession } from './ozon-session';
import { badgeCount, isOzonPage } from './badge-format';
import type { RecordingSummary, WorkOverview } from './messages';
export { badgeCount, badgeProgress, isOzonPage } from './badge-format';

type Market = 'ozon' | 'ali' | 'wb';
const marketOf=(url?:string):Market|undefined=>isOzonPage(url)?'ozon':aliKind(url)?'ali':wbKind(url)?'wb':undefined;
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
const countFor=(market:Market|undefined)=>market==='ozon'?ozonCount:market==='ali'?aliCount:market==='wb'?wbCount:-1;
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
    const [s,a,w]=await Promise.all([getOzonSession(),getAliSession(),getWbSession()]);
    const oc=s?.products.length??0,ac=a?.products.filter(p=>p.source==='product').length??0,wc=w?.products.filter(p=>p.source==='product').length??0;
    const o=s?.active?oc:-1;
    const al=a?.active?ac:-1;
    const wb=w?.active?wc:-1;
    const oldColors=(['ozon','ali','wb'] as const).map(colorFor).join();
    wbPaused=!!(w?.active&&w.paused);
    ozonPaused=!!(s?.active&&!s.listingEnabled&&s.listingStats?.phase==='paused'&&s.lastError);
    aliPaused=!!(a?.active&&a.paused);
    sessions={ozon:summary(s,oc,ozonPaused,s?.listingStats?.queued??0,s?.listingStats?.failed??0),
      ali:summary(a,ac,aliPaused,a?.tasks?.filter(t=>t.state==='pending').length??0,a?.tasks?.filter(t=>t.state==='failed').length??0),
      wb:summary(w,wc,wbPaused,w?.tasks?.filter(t=>t.state==='pending').length??0,w?.tasks?.filter(t=>t.state==='failed').length??0)};
    const first=!initialized;
    const colors=(['ozon','ali','wb'] as const).map(colorFor).join();
    if(!first&&o===ozonCount&&al===aliCount&&wb===wbCount&&colors===oldColors&&sourceTabId==null)return;
    initialized=true;
    ozonCount=o;aliCount=al;wbCount=wb;
    const active=o>=0||al>=0||wb>=0;
    await browser.action.setBadgeBackgroundColor({color:globalColor()}).catch(()=>{});
    await browser.action.setBadgeText({text:active?badgeCount(Math.max(o,0)+Math.max(al,0)+Math.max(wb,0)):''});
    await browser.action.setTitle({title:['Forum & Article Saver',...(o>=0?['Ozon: '+o]:[]),...(al>=0?['AliExpress: '+al]:[]),...(wb>=0?['Wildberries: '+wb]:[])].join(' · ')});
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
    if(area==='local'&&(changes.ozonSession||changes.aliSession||changes.wbSession))void syncRecordingBadge().catch(()=>{});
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
    if(ozonCount>=0||aliCount>=0||wbCount>=0){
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
