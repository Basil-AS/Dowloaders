import {claimablePending,claimPending,ownsPending,releasePending,jobGeneration,nextJobGeneration,sameJobRun,createTaskLookup,type JobLease} from './job-engine';
import {registerJobRecovery,needsJobRecovery} from './job-recovery';
import {withMarketRequest} from './marketplace-queue';
import {readRecording,readRecordingSummary,writeRecording,patchRecordingTaskLease} from './recording-repository';
import {createSerialExecutor} from './serial-executor';
import {createDrainScheduler} from './drain-scheduler';
import {activateFullMode} from './commerce-mode';
import { isPriceHelperTab } from './price-helper-tabs';
import { androidRuntime } from './platform-runtime';
import { collectionMode,type QueueMode } from './mobile-queue';
import { controlDiagnostic, logDiagnostic } from './diagnostics';
import { isAliHelperTab, renderAliDocument } from './aliexpress-rendered';
import { withWork } from './active-work';
import { browser } from 'wxt/browser';
import { aliKind, aliListingSource, aliPageKey, aliProductId, aliStoreId, mergeAliProducts, mergeAliSellers, hasAliDetails, completeAliProduct, aliRequestMismatch,
  type AliCapture, type AliProduct, type AliSeller, type AliCollectionSummary, type AliFetchResult } from './aliexpress';
import { fetchAliTab, readAliTab } from './pipeline';
import { DEFAULT_SETTINGS, loadSettings } from './settings';

export interface AliTask {
  url:string;kind:'product'|'store';tabId:number|null;state:'pending'|'done'|'failed';error?:string;enrich?:boolean;lease?:JobLease;
}
export interface AliSession {
  id:string;active:boolean;startedAt:string;stoppedAt:string|null;includeListing:boolean;
  products:AliProduct[];sellers:AliSeller[];
  /** Durable backlog. Old recordings without tasks remain exportable. */
  tasks?:AliTask[];
  /** Remember SSR shell behavior for the remainder of this recording. */
  renderedProducts?:boolean;
  mobileMode?:QueueMode;
  paused?:boolean;pausedUntil?:number;lastError?:string|null;consecutiveFailures?:number;nextRequestAt?:number;generation?:number;
}
export async function getAliSession():Promise<AliSession|null>{
  return readRecording<AliSession>('aliSession');
}
export function summarizeAli(s:AliSession):AliCollectionSummary{
  const tasks=s.tasks??[];
  const pending=tasks.filter(t=>t.state==='pending').length;
  return {discovered:s.products.length,productsRead:s.products.filter(p=>hasAliDetails(p)).length,
    productsComplete:s.products.filter(completeAliProduct).length,productsPartial:s.products.filter(p=>hasAliDetails(p)&&!completeAliProduct(p)).length,
    storesRead:tasks.filter(t=>t.kind==='store'&&t.state==='done').length,
    pending,failed:tasks.filter(t=>t.state==='failed').length,
    phase:!s.active?'stopped':s.paused?'paused':tasks.some(t=>t.state==='pending'&&(t.kind==='store'||s.includeListing||t.enrich))?'collecting':'waiting',lastError:s.lastError??null};
}
/** Every discovered candidate is retained. The queue limit bounds the active
 * request window, not the total number of products in a recording. */
export function addAliTasks(s:AliSession,products:AliProduct[],sellers:AliSeller[],kind:'product'|'store'|'listing',tabId:number|null):AliTask[]{
  const map=new Map((s.tasks??[]).map(t=>[t.url,t]));
  const readIds=new Set<string>(),readVariants=new Set<string>();
  for(const p of s.products)if(p.source==='product'){readIds.add(p.id);readVariants.add(JSON.stringify([p.id,p.skuId]));}
  const tasksByProduct=new Map<string,string[]>();
  const index=(url:string)=>{const id=aliProductId(url);if(id){const urls=tasksByProduct.get(id)??[];urls.push(url);tasksByProduct.set(id,urls);}};
  for(const [url,t] of map)if(t.kind==='product')index(url);
  const add=(url:string,k:AliTask['kind'])=>{
    const clean=aliPageKey(url);
    if(!clean||aliKind(clean)!==k)return;
    const existing=map.get(clean);
    if(!existing){map.set(clean,{url:clean,kind:k,tabId,state:'pending'});if(k==='product')index(clean);}
    else if(existing.state==='pending'&&tabId!==null&&existing.tabId!==tabId)map.set(clean,{...existing,tabId});
  };
  if(s.includeListing)for(const p of products)if(p.source==='listing'){
    const alreadyRead=p.skuId?readVariants.has(JSON.stringify([p.id,p.skuId])):readIds.has(p.id);
    if(!alreadyRead)add(p.url,'product');
  }
  // A manually opened product is already a document read; do not fetch it twice.
  for(const p of products)if(p.source==='product'){
    const key=aliPageKey(p.url);
    for(const url of tasksByProduct.get(p.id)??[]){
      const t=map.get(url)!;
      if((url===key||!new URL(url).searchParams.has('sku_id'))&&(!t.enrich||completeAliProduct(p)||t.state==='done'))map.set(url,{...t,state:'done',error:undefined,lease:undefined});
    }
    if(p.storeId&&/^\d{3,20}$/.test(p.storeId))add('https://aliexpress.ru/store/'+p.storeId,'store');
  }
  if(kind==='store')for(const seller of sellers){
    add(seller.url,'store');
    const key=aliPageKey(seller.url),t=key&&map.get(key);
    if(t&&key)map.set(key,{...t,state:'done',error:undefined,lease:undefined});
  }
  return [...map.values()];
}
const allowed=(s:AliSession,t:AliTask)=>t.state==='pending'&&(t.kind==='store'||s.includeListing||!!t.enrich);
const options=async()=>(await loadSettings().catch(()=>DEFAULT_SETTINGS)).ozon;
const wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
export function installAliRecording(refreshBadge:(tabId?:number)=>Promise<void>){
  const serialize=createSerialExecutor(),owner=crypto.randomUUID(),lookup=createTaskLookup<AliTask>(t=>t.url);
  const write=(s:AliSession,notify=true)=>writeRecording('aliSession',s,notify);
  const jobs=new Map<string,Promise<void>>();
  let stopping=false;
  let draining:Promise<void>|null=null;
  const put=(sessionId:string,c:AliCapture,sourceUrl:string,tabId?:number)=>serialize(async()=>{
    const s=await getAliSession();
    const kind=aliKind(sourceUrl);
    if(!s?.active||s.id!==sessionId||!kind||c.kind!==kind||c.pageKey!==aliPageKey(sourceUrl))return false;
    if(!Array.isArray(c.products)||!Array.isArray(c.sellers))return false;
    const products=c.products.filter(p=>
      typeof p?.id==='string'&&aliProductId(p.url)===p.id&&
      (kind==='product'?hasAliDetails(p)&&p.id===aliProductId(sourceUrl):
        s.includeListing&&p.source==='listing'&&(kind!=='store'||p.storeId===aliStoreId(sourceUrl))));
    const sellers=c.sellers.slice(0,1).filter(x=>x&&aliStoreId(x.url)===x.storeId&&
      (kind==='store'?x.storeId===aliStoreId(sourceUrl):kind==='product'&&products.some(p=>p.storeId===x.storeId)));
    if(products.length||sellers.length){
      const combined=products.length?mergeAliProducts(s.products,products):s.products;
      const source=aliListingSource(sourceUrl);
      const added=Math.max(0,combined.length-s.products.length);
      const tasks=addAliTasks(s,products,sellers,kind,tabId??null);
      await write({...s,products:combined,sellers:sellers.length?mergeAliSellers(s.sellers,sellers):s.sellers,tasks});
      if(source&&added>0)void logDiagnostic({site:'AliExpress',stage:'discover',code:'OK',
        tabId,item:source==='store'?aliStoreId(sourceUrl)??undefined:undefined,
        catalog:source,discovered:added});
      await refreshBadge(tabId).catch(()=>{});
    }
    return true;
  });
  const capture=async(tabId:number|undefined,force=false)=>{
    if(tabId==null||isPriceHelperTab(tabId)||isAliHelperTab(tabId)||stopping&&!force)return;
    const s=await getAliSession();if(!s?.active)return;
    const tab=await browser.tabs.get(tabId).catch(()=>undefined);
    const url=tab?.url??tab?.pendingUrl;
    const key=aliPageKey(url);
    if(!url||!key||(!force&&tab?.status==='loading'))return;
    if(aliKind(url)==='listing'&&!s.includeListing)return;
    const jobKey=s.id+':'+tabId+':'+key;
    const old=jobs.get(jobKey);if(old)return old;
    const job=(async()=>{
      try{
        const kind=aliKind(url);
        if(!kind)return;
        const data=await withWork({site:'AliExpress',tabId,kind,item:aliProductId(url)??aliStoreId(url)??''},
          ()=>readAliTab(tabId,s.includeListing,s.id));
        const current=await browser.tabs.get(tabId).catch(()=>undefined);
        if(current?.url&&(aliPageKey(current.url)===key||data?.pageKey===aliPageKey(current.url)&&kind==='product'&&!new URL(key).searchParams.has('sku_id')&&!aliRequestMismatch(key,current.url))){
          if(data)await put(s.id,data,current!.url!,tabId);
          const source=aliListingSource(url);
          if(source&&s.includeListing&&!data?.products.length)
            void logDiagnostic({site:'AliExpress',stage:'discover',code:'DETAILS_MISSING',tabId,catalog:source,discovered:0});
        }
      }catch{void logDiagnostic({site:'AliExpress',stage:'messaging',code:'MESSAGING',tabId,taskId:s.id});}
    })();
    jobs.set(jobKey,job);
    try{await job;}finally{jobs.delete(jobKey);kick();}
  };
  async function sourceTab(task:AliTask):Promise<number|null>{
    if(task.tabId!==null){
      const tab=await browser.tabs.get(task.tabId).catch(()=>undefined);
      if(tab?.id!=null&&!isPriceHelperTab(tab.id)&&!isAliHelperTab(tab.id)&&aliKind(tab.url)&&tab.status!=='loading')return tab.id;
    }
    // A closed/navigated source tab can be replaced only by an already-open
    // AliExpress tab, never as a way to retry a blocked request.
    const tabs=await browser.tabs.query({});
    return tabs.find(t=>t.id!=null&&!isPriceHelperTab(t.id)&&!isAliHelperTab(t.id)&&!t.incognito&&aliKind(t.url)&&t.status!=='loading')?.id??null;
  }
  const pause=async(id:string,error:string,until=0,expected?:number)=>serialize(async()=>{
    const s=await getAliSession();if(s?.active&&s.id===id&&(expected===undefined||jobGeneration(s)===expected))await write({...s,paused:true,pausedUntil:Math.max(s.pausedUntil??0,until),generation:nextJobGeneration(s),lastError:error});
  });
  async function drain(){
    while(!stopping){
      const s=await getAliSession();
      if(!s?.active||s.paused||collectionMode(await androidRuntime(),s.mobileMode)==='guided')return;
      const config=await options();
      const generation=jobGeneration(s);
      const window=(s.tasks??[]).filter(t=>allowed(s,t)&&claimablePending(t,generation,Date.now())).slice(0,config.queueLimit);
      const batch=window.slice(0,config.batchSize);
      if(!batch.length)return;
      for(const task of batch){
        if(stopping)return;
        const latest=await getAliSession();
        if(!sameJobRun(latest,s)||collectionMode(await androidRuntime(),latest.mobileMode)==='guided')return;
        const live=lookup(latest.tasks,task.url);
        if(!live||!allowed(latest,live)||!claimablePending(live,generation,Date.now()))continue;
        const remaining=(latest.nextRequestAt??0)-Date.now();
        if(remaining>0)await wait(remaining);
        if(stopping)return;
        const tabId=await sourceTab(live);
        if(tabId===null){await pause(s.id,'Откройте вкладку AliExpress и продолжите сбор',0,generation);return;}
        const cfg=await options();
        const permit=await serialize(async()=>{
          const current=await getAliSession();
          const item=lookup(current?.tasks,task.url);
          if(stopping||!sameJobRun(current,s)||collectionMode(await androidRuntime(),current.mobileMode)==='guided'||!item||!allowed(current,item)||!claimablePending(item,generation,Date.now()))return;
          // Claim before entering the shared provider lane. The actual start
          // deadline is persisted only after that lane has granted access.
          const claim=claimPending(item,generation,owner,Date.now());
          await patchRecordingTaskLease('aliSession',current,item,claim.lease);
          return claim;
        });
        if(!permit)continue;
        const itemId=aliProductId(task.url)??aliStoreId(task.url)??'';
        const stillAllowed=async()=>{
          const current=await getAliSession();
          const item=lookup(current?.tasks,task.url);
          return !stopping&&sameJobRun(current,s)&&collectionMode(await androidRuntime(),current.mobileMode)!=='guided'&&!!item&&allowed(current,item)&&ownsPending(item,permit,generation,Date.now());
        };
        const release=()=>serialize(async()=>{
          const current=await getAliSession();if(!sameJobRun(current,s))return;
          const item=lookup(current.tasks,task.url);if(!item)return;
          const next=releasePending(item,permit,generation);
          if(next!==item)await patchRecordingTaskLease('aliSession',current,item,next.lease);
        });
        // Persist actual request starts, including when a monitoring check
        // has held the provider lane. Respect the shared price-watch cooldown.
        const reserveStart=async()=>{
          while(await stillAllowed()){
            const current=await getAliSession();
            if(!sameJobRun(current,s))return false;
            const delay=(current.nextRequestAt??0)-Date.now();
            if(delay>0){await wait(delay);continue;}
            const outcome=await serialize(async()=>{
              const now=await getAliSession(),item=lookup(now?.tasks,task.url);
              if(stopping||!sameJobRun(now,s)||!item||!allowed(now,item)||!ownsPending(item,permit,generation,Date.now()))return 'cancel';
              const until=Number((await browser.storage.local.get('priceBlock:AliExpress'))['priceBlock:AliExpress'])||0;
              if(until>Date.now()){
                await write({...now,paused:true,pausedUntil:Math.max(now.pausedUntil??0,until),generation:nextJobGeneration(now),lastError:'MARKETPLACE_COOLDOWN'});
                return 'cancel';
              }
              if((now.nextRequestAt??0)>Date.now())return 'wait';
              await write({...now,nextRequestAt:Date.now()+cfg.requestIntervalMs},false);return 'start';
            });
            if(outcome==='start')return true;
            if(outcome==='cancel')return false;
          }
          return false;
        };
        try{
        const useRendered=!!(await getAliSession())?.renderedProducts;
        let renderedUsed=false;
        const attempt=async():Promise<AliFetchResult>=>{
          if(!await reserveStart())return {error:'AliExpress: сбор остановлен',diagnostic:{code:'CANCELLED'}};
          if(task.kind!=='product'||!useRendered){
            const started=Date.now();
            const result:AliFetchResult=await fetchAliTab(tabId,task.url)??{error:'No document response',diagnostic:{code:'TAB_UNAVAILABLE'}};
            await logDiagnostic({site:'AliExpress',stage:'html',item:itemId,tabId,taskId:s.id,durationMs:Date.now()-started,code:result.diagnostic?.code??(result.capture?'OK':'FAILED'),detail:result.diagnostic});
            if(task.kind!=='product'||!['HTML_SHELL','PARTIAL','DETAILS_MISSING'].includes(result.diagnostic?.code??'')||result.blocked)return result;
            const switched=await serialize(async()=>{
              const current=await getAliSession();
              const item=lookup(current?.tasks,task.url);
              if(stopping||!sameJobRun(current,s)||!item||!allowed(current,item)||!ownsPending(item,permit,generation,Date.now()))return false;
              await write({...current,renderedProducts:true},false);
              return true;
            });
            if(!switched)return {error:'AliExpress: сбор остановлен',diagnostic:{code:'CANCELLED'}};
            if(!await reserveStart())return {error:'AliExpress: сбор остановлен',diagnostic:{code:'CANCELLED'}};
          }
          if(!await stillAllowed())return {error:'AliExpress: сбор остановлен',diagnostic:{code:'CANCELLED'}};
          await logDiagnostic({site:'AliExpress',stage:'render-start',code:'RUN',item:itemId,tabId,taskId:s.id});
          const started=Date.now();
          renderedUsed=true;
          const rendered=await renderAliDocument(tabId,task.url,stillAllowed);
          await logDiagnostic({site:'AliExpress',stage:'render-result',item:itemId,tabId,taskId:s.id,durationMs:Date.now()-started,code:rendered.diagnostic?.code??(rendered.capture?'OK':'FAILED'),detail:rendered.diagnostic});
          return rendered;
        };
        let result:AliFetchResult,restrictedResponse:AliFetchResult|undefined,restrictionUntil=0;
        try{
          result=await withWork({site:'AliExpress',tabId,kind:task.kind,item:itemId,
            title:latest.products.find(p=>p.url===task.url)?.title?.slice(0,100)},()=>withMarketRequest('AliExpress',false,async()=>{
              const response=await attempt();
              if(response.blocked){
                restrictedResponse=response;
                const retry=typeof response.retryAfterMs==='number'&&Number.isFinite(response.retryAfterMs)&&response.retryAfterMs>0?response.retryAfterMs:60_000;
                const block='priceBlock:AliExpress';
                restrictionUntil=Date.now()+retry;
                const old=Number((await browser.storage.local.get(block))[block])||0;
                restrictionUntil=Math.max(old,restrictionUntil);
                // Publish before releasing the provider lane to the monitor.
                await browser.storage.local.set({[block]:restrictionUntil});
              }
              return response;
            }));
        }catch{
          result=restrictedResponse??{error:'AliExpress: не удалось связаться с вкладкой',diagnostic:{code:'TAB_UNAVAILABLE'}};
        }
        if(result.diagnostic?.code==='CANCELLED'){await logDiagnostic({site:'AliExpress',stage:'queue-result',code:'CANCELLED',item:itemId,tabId,taskId:s.id});return;}
        const data=result.capture;
        const product=data?.products[0];
        const seller=data?.sellers[0];
        const expectedSku=new URL(task.url).searchParams.get('sku_id');
        const valid=!!data&&data.kind===task.kind&&data.pageKey===aliPageKey(task.url)&&
          (task.kind==='product'?!!product&&hasAliDetails(product)&&product.id===aliProductId(task.url)&&
            (!expectedSku||product.skuId===expectedSku):!!seller&&seller.storeId===aliStoreId(task.url));
        if(!valid&&!result.error)result={error:'AliExpress: данные не соответствуют запрошенной карточке',diagnostic:{code:'IDENTITY_MISMATCH'}};
        await logDiagnostic({site:'AliExpress',stage:'queue-result',item:itemId,tabId,taskId:s.id,code:valid?(task.kind==='product'&&!completeAliProduct(product)?'PARTIAL':'OK'):result.diagnostic?.code??'FAILED',detail:result.diagnostic});
        const halted=await serialize(async()=>{
          const current=await getAliSession();if(stopping||!sameJobRun(current,s)||collectionMode(await androidRuntime(),current.mobileMode)==='guided')return true;
          const item=lookup(current.tasks,task.url);
          // Manual capture or a newer generation may have replaced the claim.
          if(!ownsPending(item,permit,generation,Date.now()))return false;
          const tasks=(current.tasks??[]).map(t=>t.url===task.url?
            {...t,state:valid?'done' as const:'failed' as const,error:valid?undefined:result.error,lease:undefined}:t);
          if(valid&&data){
            const ps=task.kind==='product'&&product?[product]:[];
            const ss=task.kind==='store'&&seller?[seller]:
              seller&&product?.storeId===seller.storeId?[seller]:[];
            const next:AliSession={...current,renderedProducts:!!current.renderedProducts||renderedUsed,tasks,products:ps.length?mergeAliProducts(current.products,ps):current.products,
              sellers:ss.length?mergeAliSellers(current.sellers,ss):current.sellers,consecutiveFailures:0,lastError:current.paused?current.lastError:null};
            next.tasks=addAliTasks(next,ps,ss,task.kind,tabId);
            await write(next);await refreshBadge(tabId).catch(()=>{});
            return !!next.paused;
          }
          // Android can suspend inactive tabs. Keep the candidate pending and
          // offer the guided queue instead of counting a browser lifecycle failure as a bad product.
          if(await androidRuntime()&&!result.blocked&&(result.diagnostic?.code==='TAB_UNAVAILABLE'||renderedUsed&&!valid)){
            await write({...current,mobileMode:'guided',generation:nextJobGeneration(current),lastError:'ANDROID_FOREGROUND_REQUIRED'});return true;
          }
          const consecutive=(current.consecutiveFailures??0)+1;
          const blocked=!!result.blocked;
          const halt=blocked||result.diagnostic?.code==='TAB_UNAVAILABLE'||consecutive>=cfg.failureLimit;
          await write({...current,renderedProducts:!!current.renderedProducts||renderedUsed,tasks,consecutiveFailures:consecutive,paused:halt||current.paused,generation:halt?nextJobGeneration(current):current.generation,
            pausedUntil:blocked?Math.max(current.pausedUntil??0,restrictionUntil):current.pausedUntil,
            lastError:result.error??'AliExpress document unavailable'});
          return halt||!!current.paused;
        });
        if(halted)return;
        }finally{await release();}
      }
    }
  }
  const wake=createDrainScheduler(()=>drain().catch(async()=>{
      void logDiagnostic({site:'AliExpress',stage:'storage',code:'STORAGE_ERROR'});
      // Never silently spin when the browser's storage or permissions fail.
      const s=await getAliSession().catch(()=>null);
      if(s?.active)await pause(s.id,'Не удалось сохранить или обработать очередь').catch(()=>{});
  }));
  function kick(){
    if(stopping)return;
    const pending=wake();
    if(draining===pending)return;
    draining=pending;
    void pending.finally(()=>{if(draining===pending)draining=null;}).catch(()=>{});
  }
  browser.tabs.onUpdated.addListener((id,change,tab)=>{
    if(!isPriceHelperTab(id)&&!isAliHelperTab(id)&&(change.status==='complete'||change.url&&tab.status==='complete'))void capture(id).catch(()=>{});
  });
  browser.tabs.onActivated.addListener(info=>{void capture(info.tabId).catch(()=>{});kick();});
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    if(!raw||typeof raw!=='object')return;
    const m=raw as {type?:string;sessionId?:string;capture?:AliCapture;tabId?:number;replace?:boolean;includeListing?:boolean;mobileMode?:QueueMode};
    if(m.type==='fas/ali-wake'){
      if(sender.tab?.id==null||isPriceHelperTab(sender.tab.id)||sender.frameId!==0||!aliKind(sender.url)){reply(false);return;}
      void getAliSession().then(s=>{if(s?.active&&s.id===m.sessionId){kick();reply(true);}else reply(false);},()=>reply(false));
      return true;
    }
    if(m.type==='fas/ali-observed'){
      const id=sender.tab?.id;const url=sender.url;
      if(id==null||isPriceHelperTab(id)||isAliHelperTab(id)||sender.frameId!==0||!url||!m.sessionId||!m.capture||!aliKind(url)){reply(false);return;}
      void browser.tabs.get(id).then(tab=>{
        if(aliPageKey(tab.url)!==aliPageKey(url))return false;
        return put(m.sessionId!,m.capture!,url,id);
      }).then(ok=>{reply(ok);if(ok)kick();},()=>reply(false));
      return true;
    }
    if(!['fas/ali-start','fas/ali-stop','fas/ali-add','fas/ali-clear','fas/ali-listing-mode','fas/ali-resume','fas/ali-pause','fas/ali-mode','fas/ali-retry-partial'].includes(m.type??''))return;
    if(!sender.url?.startsWith(browser.runtime.getURL('/'))){reply({error:'Forbidden'});return;}
    const run=async()=>{
      if(m.type==='fas/ali-start'){
        if(stopping)throw Error('Recording is stopping');
        await serialize(async()=>{
          const old=await getAliSession();if(old?.active)return;
          if((old?.products.length||old?.sellers.length)&&!m.replace)throw Error('Export or confirm replacement of previous recording');
          await write({id:crypto.randomUUID(),active:true,startedAt:new Date().toISOString(),stoppedAt:null,
            includeListing:!!m.includeListing,products:[],sellers:[],tasks:[],renderedProducts:false,paused:false,consecutiveFailures:0,generation:0,mobileMode:m.mobileMode==='auto'?'auto':'guided'});
        });
        await capture(m.tabId,true);await refreshBadge(m.tabId).catch(()=>{});kick();
      }else if(m.type==='fas/ali-add'){await capture(m.tabId,true);kick();}
      else if(m.type==='fas/ali-mode'){
        await serialize(async()=>{const s=await getAliSession();if(s?.active)await write({...s,generation:nextJobGeneration(s),mobileMode:m.mobileMode==='auto'?'auto':'guided'});});kick();
      }
      else if(m.type==='fas/ali-listing-mode'){
        await serialize(async()=>{const s=await getAliSession();if(s?.active)await write({...s,generation:nextJobGeneration(s),includeListing:!!m.includeListing});});
        await capture(m.tabId,true);kick();
      }else if(m.type==='fas/ali-pause'){
        const s=await getAliSession();if(s?.active)await pause(s.id,'Сбор приостановлен пользователем',s.pausedUntil??0);
      }else if(m.type==='fas/ali-retry-partial'){
        await serialize(async()=>{
          const s=await getAliSession();if(!s)return;
          if(s.paused||(s.pausedUntil??0)>Date.now())throw Error('Сначала возобновите сбор');
          const tasks=new Map((s.tasks??[]).map(t=>[t.url,t]));
          for(const p of s.products.filter(x=>hasAliDetails(x)&&!completeAliProduct(x))){
            const key=aliPageKey(p.url);if(!key)continue;
            const existing=tasks.get(key);
            // Re-read the exact saved variant, not whichever default SKU the
            // server selects today. Multiple variants remain separate tasks.
            const url=key;
            tasks.set(url,{url,kind:'product',tabId:m.tabId??existing?.tabId??null,state:'pending',enrich:true});
          }
          await write({...s,active:true,stoppedAt:null,generation:nextJobGeneration(s),renderedProducts:true,tasks:[...tasks.values()],lastError:null,consecutiveFailures:0});
        });
        await refreshBadge(m.tabId).catch(()=>{});kick();
      }else if(m.type==='fas/ali-resume'){
        await serialize(async()=>{
          const s=await getAliSession();if(!s||(!s.active&&!s.tasks?.some(t=>t.state!=='done')))return;
          const until=Math.max(s.pausedUntil??0,Number((await browser.storage.local.get('priceBlock:AliExpress'))['priceBlock:AliExpress'])||0);
          if(until>Date.now())throw Error('AliExpress Retry-After: подождите до '+new Date(until).toLocaleTimeString());
          const tasks=addAliTasks(s,s.products,[],'listing',m.tabId??null).map(t=>t.state==='failed'?{...t,state:'pending' as const,error:undefined,lease:undefined}:t);
          await write({...s,tasks,active:true,stoppedAt:null,paused:false,pausedUntil:0,generation:nextJobGeneration(s),consecutiveFailures:0,lastError:null});
        });
        await capture(m.tabId,true);await refreshBadge(m.tabId).catch(()=>{});kick();
      }else if(m.type==='fas/ali-clear'){
        await serialize(async()=>{const s=await getAliSession();if(s?.active)throw Error('Stop recording before clearing');await writeRecording('aliSession',null);});
      }else{
        if(stopping)throw Error('Recording is stopping');
        stopping=true;
        try{
          await capture(m.tabId,true);
          await Promise.allSettled([...jobs.values(),...(draining?[draining]:[])]);
          await serialize(async()=>{const s=await getAliSession();if(s?.active)await write({...s,active:false,generation:nextJobGeneration(s),stoppedAt:new Date().toISOString()});});
        }finally{stopping=false;await refreshBadge(m.tabId).catch(()=>{});}
      }
      return {session:await getAliSession()};
    };
    void controlDiagnostic('AliExpress',m.type,null,m.tabId);
    void (["fas/ali-start","fas/ali-resume","fas/ali-retry-partial"].includes(m.type??'')?activateFullMode('ali',run):run()).then(r=>{void controlDiagnostic('AliExpress',m.type,true,m.tabId,r.session?.id);reply(r);},e=>{void controlDiagnostic('AliExpress',m.type,false,m.tabId);reply({error:String((e as Error).message??e)});});
    return true;
  });
  registerJobRecovery('aliSession',async()=>{const s=await readRecordingSummary('aliSession'),active=needsJobRecovery(s);if(active&&s?.pending)kick();return active;});
}
