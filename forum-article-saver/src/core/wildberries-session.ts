import {assertRecordingTarget} from './recording-control-target';
import {authorizeRuntimeMessage,parseRuntimeMessage} from './runtime-rpc';
import {claimablePending,claimPending,ownsPending,releasePending,jobGeneration,nextJobGeneration,sameJobRun,createTaskLookup,type JobLease} from './job-engine';
import {registerJobRecovery,needsJobRecovery} from './job-recovery';
import {readRecording,readRecordingSummary,writeRecording,patchRecordingTaskLease} from './recording-repository';
import {createSerialExecutor} from './serial-executor';
import {retryReadOnce} from './retry-read';
import {withMarketRequest} from './marketplace-queue';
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

export interface WbTask {url:string;kind:'product'|'store';state:'pending'|'done'|'failed';tabId:number;error?:string;lease?:JobLease}
export interface WbSession {
  id:string;active:boolean;paused:boolean;startedAt:string;stoppedAt:string|null;includeListing:boolean;
  products:WbProduct[];sellers:WbSeller[];tasks:WbTask[];failures:number;lastError:string|null;mobileMode?:QueueMode;generation?:number;
}
const KEY='wbSession';
export async function getWbSession():Promise<WbSession|null>{
  return readRecording<WbSession>(KEY);
}
export function applyWbCapture(s:WbSession,c:WbCapture,tabId:number):WbSession{
  const products=c.products.length?mergeWbProducts(s.products,c.products):s.products,sellers=c.sellers.length?mergeWbSellers(s.sellers,c.sellers):s.sellers;
  const map=new Map(s.tasks.map(t=>[t.url,t]));
  const fullSellers=new Set(sellers.filter(x=>x.source==='store').map(x=>x.id));
  const add=(url:string,kind:WbTask['kind'],done:boolean)=>{
    if(wbKind(url)!==kind)return;
    const key=wbPageKey(url)!;
    const old=map.get(key);
    if(done)map.set(key,{url:key,kind,state:'done',tabId});
    else if(!old)map.set(key,{url:key,kind,state:'pending',tabId});
  };
  if(s.includeListing)for(const p of products)if(p.source==='listing')add(p.url,'product',false);
  for(const p of products)if(p.source==='product'){
    add(p.url,'product',wbFullDetails(p));
    if(p.sellerId)add(wbStoreUrl(p.sellerId),'store',fullSellers.has(p.sellerId));
  }
  for(const seller of sellers)add(seller.url,'store',seller.source==='store');
  return {...s,products,sellers,tasks:[...map.values()]};
}
export function installWbRecording(refreshBadge:(tabId?:number)=>Promise<void>){
  const serial=createSerialExecutor(),owner=crypto.randomUUID(),lookup=createTaskLookup<WbTask>(t=>t.url);
  const write=(s:WbSession,notify=true)=>writeRecording(KEY,s,notify);
  const put=(sessionId:string,c:WbCapture,url:string,tabId:number,expandedAttempt=false)=>serial(async()=>{
    const s=await getWbSession(),kind=wbKind(url);
    if(!s?.active||s.id!==sessionId||!kind||c?.kind!==kind||c.pageKey!==wbPageKey(url)||!Array.isArray(c.products)||!Array.isArray(c.sellers))return false;
    const products=c.products.filter(p=>p?.market==='Wildberries'&&wbProductId(p.url)===p.id&&(kind==='product'?p.source==='product'&&p.id===wbProductId(url):s.includeListing&&p.source==='listing'&&(kind!=='store'||p.sellerId===wbStoreId(url))));
    const sellers=c.sellers.filter(p=>wbStoreId(p?.url)===p?.id&&(kind==='store'?p.id===wbStoreId(url):kind==='product'&&products.some(x=>x.sellerId===p.id)));
    if(products.length||sellers.length){
      const next=applyWbCapture(s,{...c,products,sellers},tabId);
      if(expandedAttempt&&kind==='product'&&products.some(p=>p.price!=null||p.walletPrice!=null))next.tasks=next.tasks.map(t=>t.url===wbPageKey(url)?{...t,state:products.some(wbFullDetails)?'done':'failed',error:products.some(wbFullDetails)?undefined:'PARTIAL',lease:undefined}:t);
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
        const generation=jobGeneration(s);
        const task=await serial(async()=>{
          const now=await getWbSession();
          if(!sameJobRun(now,s)||collectionMode(await androidRuntime(),now.mobileMode)==='guided')return;
          const item=now.tasks.find(t=>claimablePending(t,generation,Date.now()));if(!item)return;
          const claim=claimPending(item,generation,owner,Date.now());
          await patchRecordingTaskLease(KEY,now,item,claim.lease);
          return claim;
        });
        if(!task)return;
        const allowed=async()=>{
          const now=await getWbSession();
          return sameJobRun(now,s)&&collectionMode(await androidRuntime(),now.mobileMode)!=='guided'&&ownsPending(lookup(now.tasks,task.url),task,generation,Date.now());
        };
        const release=()=>serial(async()=>{
          const now=await getWbSession();if(!sameJobRun(now,s))return;
          const current=lookup(now.tasks,task.url);if(!current)return;
          const next=releasePending(current,task,generation);
          if(next!==current)await patchRecordingTaskLease(KEY,now,current,next.lease);
        });
        const item=task.kind==='product'?wbProductId(task.url):wbStoreId(task.url);
        const title=task.kind==='product'?s.products.find(p=>p.id===item)?.title:s.sellers.find(x=>x.id===item)?.name;
        const started=Date.now();
        void logDiagnostic({site:'Wildberries',stage:'render-start',code:'RUN',item:item??undefined,tabId:task.tabId,taskId:s.id});
        try{
        const result=await withWork({site:'Wildberries',tabId:task.tabId,kind:task.kind,item:item??'',title},()=>withMarketRequest('Wildberries',false,()=>retryReadOnce(
          ()=>renderWbDocument(task.url,allowed),allowed,
          ()=>{void logDiagnostic({site:'Wildberries',stage:'render-result',code:'WAIT',item:item??undefined,tabId:task.tabId,taskId:s.id});},
        )));
        if(result.error==='CANCELLED'){void logDiagnostic({site:'Wildberries',stage:'queue-result',code:'CANCELLED',item:item??undefined,tabId:task.tabId,taskId:s.id,durationMs:Date.now()-started});return;}
        const halted=await serial(async()=>{
          const current=await getWbSession();
          if(!sameJobRun(current,s)||collectionMode(await androidRuntime(),current.mobileMode)==='guided')return true;
          if(!ownsPending(lookup(current.tasks,task.url),task,generation,Date.now()))return false;
          const c=result.capture;
          const product=c?.products.find(p=>p.id===item&&p.source==='product'&&(p.price!=null||p.walletPrice!=null));
          const seller=c?.sellers.find(p=>p.id===item&&p.source==='store');
          const valid=c&&c.pageKey===task.url&&(task.kind==='product'?!!product:!!seller);
          const partial=valid&&task.kind==='product'&&!wbFullDetails(product);
          const code=valid?(partial?'PARTIAL':'OK'):result.blocked?'BLOCKED':result.error==='DETAILS_MISSING'?'DETAILS_MISSING':result.error==='MESSAGING'?'MESSAGING':result.error==='PERMISSION'?'PERMISSION':result.error==='TAB_UNAVAILABLE'?'TAB_UNAVAILABLE':result.error==='TIMEOUT'?'TIMEOUT':result.error==='HELPER_ACTIVATED'?'HELPER_ACTIVATED':result.error==='MARKETPLACE_COOLDOWN'?'BLOCKED':result.error==='IDENTITY_MISMATCH'?'IDENTITY_MISMATCH':'FAILED';
          void logDiagnostic({site:'Wildberries',stage:'queue-result',code,item:item??undefined,tabId:task.tabId,taskId:s.id,durationMs:Date.now()-started});
          if(valid&&c){
            const next=applyWbCapture(current,{...c,products:task.kind==='product'&&product?[product]:[],sellers:task.kind==='store'&&seller?[seller]:c.sellers.filter(x=>x.id===product?.sellerId)},task.tabId);
            await write({...next,tasks:next.tasks.map(t=>t.url===task.url?{...t,state:partial?'failed':'done',error:partial?'PARTIAL':undefined,lease:undefined}:t),failures:0,lastError:partial?'PARTIAL':null});
            await refreshBadge(task.tabId).catch(()=>{});
            return false;
          }
          if(await androidRuntime()&&!result.blocked&&['TAB_UNAVAILABLE','HELPER_ACTIVATED','MESSAGING','DETAILS_MISSING'].includes(result.error??'')){
            await write({...current,mobileMode:'guided',generation:nextJobGeneration(current),lastError:'ANDROID_FOREGROUND_REQUIRED'});return true;
          }
          const failures=current.failures+1,paused=!!result.blocked||failures>=3||result.error==='PERMISSION';
          await write({...current,failures,paused,generation:paused?nextJobGeneration(current):current.generation,lastError:result.error??'DETAILS_MISSING',
            tasks:current.tasks.map(t=>t.url===task.url?{...t,state:'failed',error:result.error??'DETAILS_MISSING',lease:undefined}:t)});
          return paused;
        });
        if(halted)return;
        }finally{await release();}
      }
    }catch{
      void logDiagnostic({site:'Wildberries',stage:'storage',code:'STORAGE_ERROR'});
      await serial(async()=>{const s=await getWbSession();if(s?.active)await write({...s,paused:true,generation:nextJobGeneration(s),lastError:'STORAGE_OR_QUEUE'});}).catch(()=>{});
    }
  }
  const wake=createDrainScheduler(drain);
  const kick=()=>void wake().catch(()=>{void logDiagnostic({site:'Wildberries',stage:'storage',code:'STORAGE_ERROR'});});
  browser.tabs.onUpdated.addListener((id,change,tab)=>{if(!isPriceHelperTab(id)&&!isWbHelperTab(id)&&(change.status==='complete'||change.url&&tab.status==='complete')&&wbKind(tab.url))void capture(id).then(kick);});
  browser.tabs.onActivated.addListener(info=>{if(!isWbHelperTab(info.tabId)&&!isPriceHelperTab(info.tabId))void capture(info.tabId).then(kick);});
  registerJobRecovery(KEY,async()=>{const s=await readRecordingSummary(KEY),active=needsJobRecovery(s);if(active&&s?.pending)kick();return active;});
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    const parsed=parseRuntimeMessage('wbSession',raw);
    if(!parsed)return;
    if(!authorizeRuntimeMessage('wbSession',parsed,sender,browser.runtime.getURL('/'),browser.runtime.id)){reply((parsed as {type?:string}).type==='fas/wb-observed'?false:{error:'Forbidden'});return;}
    const m=parsed as {type?:string;sessionId?:string;capture?:WbCapture;tabId?:number;replace?:boolean;includeListing?:boolean;mobileMode?:QueueMode};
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
          await write({id:crypto.randomUUID(),active:true,paused:false,startedAt:new Date().toISOString(),stoppedAt:null,includeListing:m.includeListing!==false,products:[],sellers:[],tasks:[],failures:0,lastError:null,generation:0,mobileMode:m.mobileMode==='auto'?'auto':'guided'});
        });
        await capture(m.tabId);kick();
      }else if(m.type==='fas/wb-add'){await capture(m.tabId);kick();}
      else if(m.type==='fas/wb-mode'){await serial(async()=>{const s=await getWbSession();if(s?.active)await write({...s,generation:nextJobGeneration(s),mobileMode:m.mobileMode==='auto'?'auto':'guided'});});kick();}
      else if(m.type==='fas/wb-resume'){
        const block=Number((await browser.storage.local.get(WB_BLOCK))[WB_BLOCK])||0;
        if(block>Date.now())throw Error('Marketplace cooldown until '+new Date(block).toLocaleString());
        await serial(async()=>{const s=await getWbSession();if(s)await write({...s,active:true,paused:false,generation:nextJobGeneration(s),stoppedAt:null,failures:0,lastError:null,tasks:s.tasks.map(t=>t.state==='failed'?{...t,state:'pending',error:undefined,lease:undefined}:t)});});
        await capture(m.tabId);kick();
      }else if(m.type==='fas/wb-pause'){
        await serial(async()=>{const s=await getWbSession();if(s?.active)await write({...s,paused:true,generation:nextJobGeneration(s)});});
      }else if(m.type==='fas/wb-stop'){
        await serial(async()=>{const s=await getWbSession();assertRecordingTarget(s,m.sessionId);if(s?.active)await write({...s,active:false,generation:nextJobGeneration(s),stoppedAt:new Date().toISOString()});});
      }else if(m.type==='fas/wb-clear'){
        await serial(async()=>{const s=await getWbSession();if(s?.active)throw Error('Stop recording before clearing');await writeRecording(KEY,null);});
      }
      await refreshBadge(m.tabId).catch(()=>{});
      const session=await getWbSession();if(m.type==='fas/wb-stop')assertRecordingTarget(session,m.sessionId);
      return {session};
    };
    void controlDiagnostic('Wildberries',m.type,null,m.tabId);
    void (["fas/wb-start","fas/wb-resume"].includes(m.type??'')?activateFullMode('wb',run):run()).then(r=>{void controlDiagnostic('Wildberries',m.type,true,m.tabId,r.session?.id);reply(r);},e=>{void controlDiagnostic('Wildberries',m.type,false,m.tabId);reply({error:String((e as Error).message??e)});});return true;
  });
}
