import { getAliSession } from './aliexpress-session';
import { aliKind } from './aliexpress';
import { browser } from 'wxt/browser';
import { getOzonSession } from './ozon-session';
import { badgeCount, isOzonPage } from './badge-format';
export { badgeCount, badgeProgress, isOzonPage } from './badge-format';

type Market = 'ozon' | 'ali';
const marketOf=(url?:string):Market|undefined=>isOzonPage(url)?'ozon':aliKind(url)?'ali':undefined;
let queue: Promise<unknown> = Promise.resolve();
let ozonCount=-1,aliCount=-1;
let initialized=false;
let ozonPaused=false,aliPaused=false;
const revisions = new Map<number, number>();
const recordingTabs = new Map<number,Market>();
const enqueue = (fn: () => Promise<void>): Promise<void> => {
  const job = queue.then(fn);
  queue = job.catch(() => {});
  return job;
};
const clearTab = async (tabId: number) => {
  // Firefox requires explicit null to remove tab-local override.
  await browser.action.setBadgeText({ tabId, text: null as unknown as string }).catch(() => {});
};
const countFor=(market:Market|undefined)=>market==='ozon'?ozonCount:market==='ali'?aliCount:-1;
export const recordingCounts=()=>({ozon:ozonCount,ali:aliCount});
export const recordingPauses=()=>({ozon:ozonPaused,ali:aliPaused});

async function paint(tabId:number,market:Market) {
  const count=countFor(market);
  if(count<0)return;
  if(recordingTabs.get(tabId)!==market){
    revisions.set(tabId,(revisions.get(tabId)??0)+1);
    await clearTab(tabId);
  }
  recordingTabs.set(tabId,market);
  await browser.action.setBadgeBackgroundColor({tabId,color:'#b3261e'}).catch(()=>{});
  await browser.action.setBadgeText({tabId,text:badgeCount(count)}).catch(()=>{});
}
async function forget(tabId:number) {
  if(!recordingTabs.delete(tabId))return;
  revisions.set(tabId,(revisions.get(tabId)??0)+1);
  await clearTab(tabId);
}
export function syncRecordingBadge(sourceTabId?:number,sourceMarket?:Market):Promise<void> {
  return enqueue(async()=>{
    const [s,a]=await Promise.all([getOzonSession(),getAliSession()]);
    const o=s?.active?s.products.length:-1;
    const al=a?.active?a.products.filter(p=>p.source==='product').length:-1;
    ozonPaused=!!(s?.active&&!s.listingEnabled&&s.listingStats?.phase==='paused'&&s.lastError);
    aliPaused=!!(a?.active&&a.paused);
    const first=!initialized;
    if(!first&&o===ozonCount&&al===aliCount&&sourceTabId==null)return;
    initialized=true;
    ozonCount=o;aliCount=al;
    const active=o>=0||al>=0;
    await browser.action.setBadgeBackgroundColor({color:'#b3261e'}).catch(()=>{});
    await browser.action.setBadgeText({text:active?badgeCount(Math.max(o,0)+Math.max(al,0)):''});
    await browser.action.setTitle({title:'Forum & Article Saver'+(active?' · '+(o>=0?'Ozon: '+o:'')+(o>=0&&al>=0?' · ':'')+(al>=0?'AliExpress: '+al:''):'')});
    const tabs=await browser.tabs.query({});
    const present=new Set<number>();
    for(const tab of tabs){
      if(tab.id==null)continue;
      present.add(tab.id);
      const market=tab.url?marketOf(tab.url):recordingTabs.get(tab.id)??(tab.id===sourceTabId?sourceMarket:undefined);
      if(market&&countFor(market)>=0)await paint(tab.id,market);
      else if(first&&market&&!recordingTabs.has(tab.id))await clearTab(tab.id);
      else await forget(tab.id);
    }
    if(sourceTabId!=null&&!present.has(sourceTabId)){
      const tab=await browser.tabs.get(sourceTabId).catch(()=>undefined);
      if(tab){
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
    if(area==='local'&&(changes.ozonSession||changes.aliSession))void syncRecordingBadge().catch(()=>{});
  });
  browser.tabs.onRemoved.addListener(id=>{revisions.delete(id);recordingTabs.delete(id);});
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
    if(ozonCount>=0||aliCount>=0){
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
