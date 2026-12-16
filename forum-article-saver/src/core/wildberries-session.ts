import {waitForRecovery} from './recovery-runtime';
import {activateFullMode} from './commerce-mode';
import { isPriceHelperTab } from './price-helper-tabs';
import { androidRuntime } from './platform-runtime';
import { collectionMode,type QueueMode } from './mobile-queue';
import { browser } from 'wxt/browser';
import { wbKind,wbPageKey,wbProductId,wbStoreId,wbStoreUrl,wbFullDetails,mergeWbProducts,mergeWbSellers,type WbCapture,type WbProduct,type WbSeller } from './wildberries';
import { readWbTab } from './pipeline';
import { renderWbDocument,isWbHelperTab,WB_BLOCK } from './wildberries-rendered';
import { controlDiagnostic, logDiagnostic } from './diagnostics';
import { withWork } from './active-work';
import { createDrainScheduler } from './drain-scheduler';
import {summarizeWb} from './wildberries-session-model';
export {summarizeWb} from './wildberries-session-model';

export interface WbTask {url:string;kind:'product'|'store';state:'pending'|'done'|'failed';tabId:number;error?:string}
export interface WbSession {
  id:string;active:boolean;recoveryStopped?:boolean;paused:boolean;startedAt:string;stoppedAt:string|null;includeListing:boolean;
  products:WbProduct[];sellers:WbSeller[];tasks:WbTask[];failures:number;lastError:string|null;mobileMode?:QueueMode;
}
const KEY='wbSession',ALARM='wb-recording-wake';
export async function getWbSession():Promise<WbSession|null>{
  await waitForRecovery();
  const s=(await browser.storage.local.get(KEY))[KEY] as WbSession|undefined;return s?normalizeWbSession(s):null;
}
const wbTaskKey=(t:WbTask)=>t.kind==='store'&&wbStoreId(t.url)?wbStoreUrl(wbStoreId(t.url)!):wbPageKey(t.url)??t.url;
function wbTaskMap(tasks:readonly WbTask[]){
  const map=new Map<string,WbTask>();
  const priority=(t:WbTask)=>t.state==='done'?2:t.state==='failed'?1:0;
  for(const t of tasks){const key=wbTaskKey(t),old=map.get(key);if(!old||priority(t)>priority(old))map.set(key,key===t.url?t:{...t,url:key});}
  return map;
}
export function normalizeWbSession(s:WbSession):WbSession{
  const products=mergeWbProducts(s.products,[]),complete=new Set(products.filter(wbFullDetails).map(p=>p.id));
  const tasks=[...wbTaskMap(s.tasks).values()].map(t=>t.kind==='product'&&t.state==='pending'&&complete.has(wbProductId(t.url)??'')?{...t,state:'done' as const}:t);
  return {...s,products,tasks};
}
export function applyWbCapture(s:WbSession,c:WbCapture,tabId:number):WbSession{
  const products=mergeWbProducts(s.products,c.products),sellers=mergeWbSellers(s.sellers,c.sellers);
  const map=wbTaskMap(s.tasks);
  const add=(url:string,kind:WbTask['kind'],done:boolean)=>{
    if(wbKind(url)!==kind)return;
    const key=kind==='store'?wbStoreUrl(wbStoreId(url)!):wbPageKey(url)!;
    const old=map.get(key);
    if(done&&old?.state!=='done')map.set(key,{url:key,kind,state:'done',tabId});
    else if(!old)map.set(key,{url:key,kind,state:'pending',tabId});
  };
  if(s.includeListing)for(const p of products)if(p.source==='listing')add(p.url,'product',false);
  for(const p of products)if(p.source==='product'){
    add(p.url,'product',wbFullDetails(p));
    if(p.sellerId)add(wbStoreUrl(p.sellerId),'store',sellers.some(x=>x.id===p.sellerId&&x.source==='store'));
  }
  for(const seller of sellers)add(seller.url,'store',seller.source==='store');
  return {...s,products,sellers,tasks:[...map.values()]};
}
export function installWbRecording(refreshBadge:(tabId?:number)=>Promise<void>){
  let pending:Promise<unknown>=Promise.resolve();
  const serial=<T>(fn:()=>Promise<T>):Promise<T>=>{const job=pending.then(fn);pending=job.catch(()=>{});return job;};
  const write=(s:WbSession)=>browser.storage.local.set({[KEY]:normalizeWbSession(s)});
  const put=(sessionId:string,c:WbCapture,url:string,tabId:number,expandedAttempt=false)=>serial(async()=>{
    const s=await getWbSession(),kind=wbKind(url);
    if(!s?.active||s.id!==sessionId||!kind||c?.kind!==kind||c.pageKey!==wbPageKey(url)||!Array.isArray(c.products)||!Array.isArray(c.sellers))return false;
    const products=c.products.filter(p=>p?.market==='Wildberries'&&wbProductId(p.url)===p.id&&(kind==='product'?p.source==='product'&&p.id===wbProductId(url):s.includeListing&&p.source==='listing'&&(kind!=='store'||p.sellerId===wbStoreId(url))));
    const sellers=c.sellers.filter(p=>wbStoreId(p?.url)===p?.id&&(kind==='store'?p.id===wbStoreId(url):kind==='product'&&products.some(x=>x.sellerId===p.id)));
    if(products.length||sellers.length){
      const next=applyWbCapture(s,{...c,products,sellers},tabId);
      if(expandedAttempt&&kind==='product'&&products.some(p=>p.price!=null||p.walletPrice!=null))next.tasks=next.tasks.map(t=>t.url===wbPageKey(url)?{...t,state:products.some(wbFullDetails)?'done':'failed',error:products.some(wbFullDetails)?undefined:'PARTIAL'}:t);
      await write(next);
      if(next.products.length>s.products.length)void logDiagnostic({site:'Wildberries',stage:'discover',code:'OK',tabId,discovered:next.products.length-s.products.length,catalog:c.catalog??undefined});
      await refreshBadge(tabId).catch(()=>{});
    }
    return true;
  });
  const capturing=new Map<number,Promise<void>>();
  const capture=async(tabId:number|undefined)=>{
    if(tabId==null||isPriceHelperTab(tabId)||isWbHelperTab(tabId))return;
    if(capturing.has(tabId))return capturing.get(tabId);
    const job=(async()=>{
      const s=await getWbSession();if(!s?.active)return;
      const tab=await browser.tabs.get(tabId).catch(()=>undefined);
      if(!tab?.url||!wbKind(tab.url)||tab.status==='loading')return;
      const key=wbPageKey(tab.url);
      const guided=collectionMode(await androidRuntime(),s.mobileMode)==='guided';
      const expand=guided&&!s.paused&&wbKind(tab.url)==='product'&&s.tasks.some(t=>t.url===key&&t.state==='pending')&&tab.active;
      const data=await readWbTab(tabId,s.includeListing,s.id,expand);
      const current=await browser.tabs.get(tabId).catch(()=>undefined);
      if(current?.url&&wbPageKey(current.url)===key){
        if(data.capture)await put(s.id,data.capture,current.url,tabId,expand);
        void logDiagnostic({site:'Wildberries',stage:'capture',code:data.capture?(data.error==='PARTIAL'?'PARTIAL':'OK'):'DETAILS_MISSING',tabId,taskId:s.id,item:wbProductId(tab.url)??undefined});
      }
    })().catch(()=>{void logDiagnostic({site:'Wildberries',stage:'messaging',code:'MESSAGING',tabId});}).finally(()=>capturing.delete(tabId));
    capturing.set(tabId,job);return job;
  };
  async function drain(){
    try{
      for(;;){
        const s=await getWbSession();
        if(!s?.active||s.paused||collectionMode(await androidRuntime(),s.mobileMode)==='guided')return;
        const task=s.tasks.find(t=>t.state==='pending');
        if(!task)return;
        const allowed=async()=>{
          const now=await getWbSession();return !!now?.active&&!now.paused&&now.id===s.id&&collectionMode(await androidRuntime(),now.mobileMode)!=='guided'&&now.tasks.some(t=>t.url===task.url&&t.state==='pending');
        };
        const item=task.kind==='product'?wbProductId(task.url):wbStoreId(task.url);
        const title=task.kind==='product'?s.products.find(p=>p.id===item)?.title:s.sellers.find(x=>x.id===item)?.name;
        const started=Date.now();
        void logDiagnostic({site:'Wildberries',stage:'render-start',code:'RUN',item:item??undefined,tabId:task.tabId,taskId:s.id});
        const result=await withWork({site:'Wildberries',tabId:task.tabId,kind:task.kind,item:item??'',title},()=>renderWbDocument(task.url,allowed));
        if(result.error==='CANCELLED'){void logDiagnostic({site:'Wildberries',stage:'queue-result',code:'CANCELLED',item:item??undefined,tabId:task.tabId,taskId:s.id,durationMs:Date.now()-started});return;}
        const halted=await serial(async()=>{
          const current=await getWbSession();
          if(!current?.active||current.id!==s.id||current.paused)return true;
          if(!current.tasks.some(t=>t.url===task.url&&t.state==='pending'))return false;
          const c=result.capture;
          const product=c?.products.find(p=>p.id===item&&p.source==='product'&&(p.price!=null||p.walletPrice!=null));
          const seller=c?.sellers.find(p=>p.id===item&&p.source==='store');
          const valid=c&&c.pageKey===task.url&&(task.kind==='product'?!!product:!!seller);
          const partial=valid&&task.kind==='product'&&!wbFullDetails(product);
          const code=valid?(partial?'PARTIAL':'OK'):result.blocked?'BLOCKED':result.error==='DETAILS_MISSING'?'DETAILS_MISSING':result.error==='MESSAGING'?'MESSAGING':result.error==='PERMISSION'?'PERMISSION':result.error==='TAB_UNAVAILABLE'?'TAB_UNAVAILABLE':result.error==='TIMEOUT'?'TIMEOUT':result.error==='HELPER_ACTIVATED'?'HELPER_ACTIVATED':result.error==='MARKETPLACE_COOLDOWN'?'BLOCKED':result.error==='IDENTITY_MISMATCH'?'IDENTITY_MISMATCH':'FAILED';
          void logDiagnostic({site:'Wildberries',stage:'queue-result',code,item:item??undefined,tabId:task.tabId,taskId:s.id,durationMs:Date.now()-started});
          if(valid&&c){
            const next=applyWbCapture(current,{...c,products:task.kind==='product'&&product?[product]:[],sellers:task.kind==='store'&&seller?[seller]:c.sellers.filter(x=>x.id===product?.sellerId)},task.tabId);
            await write({...next,tasks:next.tasks.map(t=>t.url===task.url?{...t,state:partial?'failed':'done',error:partial?'PARTIAL':undefined}:t),failures:0,lastError:partial?'PARTIAL':null});
            await refreshBadge(task.tabId).catch(()=>{});
            return false;
          }
          if(await androidRuntime()&&!result.blocked&&['TAB_UNAVAILABLE','HELPER_ACTIVATED','MESSAGING','DETAILS_MISSING'].includes(result.error??'')){
            await write({...current,mobileMode:'guided',lastError:'ANDROID_FOREGROUND_REQUIRED'});return true;
          }
          const failures=current.failures+1,paused=!!result.blocked||failures>=3||result.error==='PERMISSION';
          await write({...current,failures,paused,lastError:result.error??'DETAILS_MISSING',
            tasks:current.tasks.map(t=>t.url===task.url?{...t,state:'failed',error:result.error??'DETAILS_MISSING'}:t)});
          return paused;
        });
        if(halted)return;
      }
    }catch{
      void logDiagnostic({site:'Wildberries',stage:'storage',code:'STORAGE_ERROR'});
      await serial(async()=>{const s=await getWbSession();if(s?.active)await write({...s,paused:true,lastError:'STORAGE_OR_QUEUE'});}).catch(()=>{});
    }
  }
  const wake=createDrainScheduler(drain);
  const kick=()=>void wake().catch(()=>{void logDiagnostic({site:'Wildberries',stage:'storage',code:'STORAGE_ERROR'});});
  browser.tabs.onUpdated.addListener((id,change,tab)=>{if(!isPriceHelperTab(id)&&!isWbHelperTab(id)&&(change.status==='complete'||change.url&&tab.status==='complete')&&wbKind(tab.url))void capture(id).then(kick);});
  browser.tabs.onActivated.addListener(info=>{if(!isWbHelperTab(info.tabId)&&!isPriceHelperTab(info.tabId))void capture(info.tabId).then(kick);});
  browser.alarms.onAlarm.addListener(a=>{if(a.name===ALARM)kick();});
  const schedule=async()=>{if(!await browser.alarms.get(ALARM))await browser.alarms.create(ALARM,{periodInMinutes:1});kick();};
  browser.runtime.onStartup.addListener(schedule);
  browser.runtime.onInstalled.addListener(schedule);
  void schedule().catch(()=>{});
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    if(!raw||typeof raw!=='object')return;
    const m=raw as {type?:string;sessionId?:string;capture?:WbCapture;tabId?:number;replace?:boolean;includeListing?:boolean;mobileMode?:QueueMode};
    if(m.type==='fas/wb-observed'){
      const id=sender.tab?.id,url=sender.url;
      if(id==null||isPriceHelperTab(id)||isWbHelperTab(id)||sender.frameId!==0||!url||!m.sessionId||!m.capture||!wbKind(url)){reply(false);return;}
      void browser.tabs.get(id).then(t=>wbPageKey(t.url)===wbPageKey(url)?put(m.sessionId!,m.capture!,url,id):false).then(ok=>{reply(ok);if(ok)kick();},()=>reply(false));
      return true;
    }
    if(!['fas/wb-start','fas/wb-stop','fas/wb-add','fas/wb-clear','fas/wb-resume','fas/wb-pause','fas/wb-mode'].includes(m.type??''))return;
    if(!sender.url?.startsWith(browser.runtime.getURL('/'))){reply({error:'Forbidden'});return;}
    const run=async()=>{
      if(m.type==='fas/wb-start'){
        if(!await browser.permissions.contains({origins:['https://www.wildberries.ru/*']}))throw Error('PERMISSION');
        await serial(async()=>{
          const old=await getWbSession();if(old?.active)return;
          if((old?.products.length||old?.sellers.length)&&!m.replace)throw Error('Confirm replacement of previous recording');
          await write({id:crypto.randomUUID(),active:true,paused:false,startedAt:new Date().toISOString(),stoppedAt:null,includeListing:m.includeListing!==false,products:[],sellers:[],tasks:[],failures:0,lastError:null,mobileMode:m.mobileMode==='auto'?'auto':'guided'});
        });
        await capture(m.tabId);kick();
      }else if(m.type==='fas/wb-add'){await capture(m.tabId);kick();}
      else if(m.type==='fas/wb-mode'){await serial(async()=>{const s=await getWbSession();if(s?.active)await write({...s,mobileMode:m.mobileMode==='auto'?'auto':'guided'});});kick();}
      else if(m.type==='fas/wb-resume'){
        const block=Number((await browser.storage.local.get(WB_BLOCK))[WB_BLOCK])||0;
        if(block>Date.now())throw Error('Marketplace cooldown until '+new Date(block).toLocaleString());
        await serial(async()=>{const s=await getWbSession();if(s)await write({...s,active:true,recoveryStopped:false,paused:false,stoppedAt:null,failures:0,lastError:null,tasks:s.tasks.map(t=>t.state==='failed'?{...t,state:'pending',error:undefined}:t)});});
        await capture(m.tabId);kick();
      }else if(m.type==='fas/wb-pause'){
        await serial(async()=>{const s=await getWbSession();if(s?.active)await write({...s,paused:true});});
      }else if(m.type==='fas/wb-stop'){
        await serial(async()=>{const s=await getWbSession();if(s?.active)await write({...s,active:false,stoppedAt:new Date().toISOString()});});
      }else if(m.type==='fas/wb-clear'){
        await serial(async()=>{const s=await getWbSession();if(s?.active)throw Error('Stop recording before clearing');await browser.storage.local.remove(KEY);});
      }
      await refreshBadge(m.tabId).catch(()=>{});
      return {session:await getWbSession()};
    };
    void controlDiagnostic('Wildberries',m.type,null,m.tabId);
    void (["fas/wb-start","fas/wb-resume"].includes(m.type??'')?activateFullMode('wb',run):run()).then(r=>{void controlDiagnostic('Wildberries',m.type,true,m.tabId,r.session?.id);reply(r);},e=>{void controlDiagnostic('Wildberries',m.type,false,m.tabId);reply({error:String((e as Error).message??e)});});return true;
  });
}

