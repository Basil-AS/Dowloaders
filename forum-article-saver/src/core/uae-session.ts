import {browser} from 'wxt/browser';
import {createDrainScheduler} from './drain-scheduler';
import {completeUaeTask,mergeUaeCandidates,type UaeSession} from './uae-session-model';
import {UAE_MARKETS,uaeListingMarket,uaeProductKey,type UaeMarketId,type UaeProduct} from './uae-marketplaces';
import type {UaeFetchResult} from './uae-listing-content';

const key=(market:UaeMarketId)=>'uaeSession:'+market;
export const getUaeSession=(market:UaeMarketId)=>browser.storage.local.get(key(market)).then(x=>(x[key(market)] as UaeSession|undefined)??null);
export function summarizeUae(s:UaeSession){return {products:s.products.length,details:s.products.filter(p=>p.source==='product').length,pending:s.tasks.filter(t=>t.state==='pending').length,failed:s.tasks.filter(t=>t.state==='failed').length};}

export function installUaeRecording(){
  let serial:Promise<unknown>=Promise.resolve(),draining:Promise<void>|null=null;
  const serialize=<T>(fn:()=>Promise<T>)=>{const job=serial.then(fn);serial=job.catch(()=>{});return job;};
  const write=(s:UaeSession)=>browser.storage.local.set({[key(s.market)]:s});
  const get=(market:UaeMarketId)=>getUaeSession(market);
  const pausedError=async(market:UaeMarketId,id:string,error:string,blocked=false)=>serialize(async()=>{
    const s=await get(market);if(!s||s.id!==id)return;
    await write({...s,paused:blocked||s.consecutiveFailures>=4,lastError:error});
  });
  async function drain(market:UaeMarketId){
    while(true){
      const s=await get(market);if(!s?.active||s.paused)return;
      const task=s.tasks.find(t=>t.state==='pending');if(!task)return;
      const tab=await browser.tabs.get(s.sourceTabId).catch(()=>undefined);
      if(!tab?.url||tab.discarded){await pausedError(market,s.id,'SOURCE_TAB_CLOSED',true);return;}
      const liveMarket=uaeListingMarket(tab.url)??(uaeProductKey(tab.url,market)?market:null);
      if(liveMarket!==market){await pausedError(market,s.id,'OPEN_A_STORE_LISTING_TO_CONTINUE',true);return;}
      const waitMs=(s.nextRequestAt??0)-Date.now();if(waitMs>0)await new Promise(r=>setTimeout(r,waitMs));
      const permit=await serialize(async()=>{
        const now=await get(market),item=now?.tasks.find(t=>t.key===task.key);
        if(!now?.active||now.paused||now.id!==s.id||item?.state!=='pending')return null;
        await write({...now,nextRequestAt:Date.now()+1500});return now;
      });
      if(!permit)return;
      let result:UaeFetchResult;
      try{result=await browser.tabs.sendMessage(permit.sourceTabId,{type:'fas/uae-fetch',market,url:task.url},{frameId:0}) as UaeFetchResult;}
      catch{result={error:'SOURCE_TAB_UNAVAILABLE'};}
      const product=result?.product,valid=!!product&&product.source==='product'&&uaeProductKey(product.url,market)===task.key;
      await serialize(async()=>{
        const current=await get(market);if(!current||current.id!==permit.id)return;
        const currentTask=current.tasks.find(t=>t.key===task.key);if(currentTask?.state!=='pending')return;
        if(valid){
          const completed=completeUaeTask(current,task.url,product!);await write(completed);return;
        }
        const error=result?.error??'DETAILS_MISSING',failures=current.consecutiveFailures+1,blocked=!!result?.blocked||result?.status===403||result?.status===429||error==='SOURCE_TAB_UNAVAILABLE';
        const next={...current,consecutiveFailures:failures,lastError:error,paused:blocked||failures>=4,
          tasks:current.tasks.map(t=>t.key===task.key?{...t,state:'failed' as const,error}:t)};
        await write(next);
      });
      const after=await get(market);if(!after?.active||after.paused)return;
    }
  }
  const drains=new Map<UaeMarketId,ReturnType<typeof createDrainScheduler>>();
  const activeDrains=new Map<UaeMarketId,Promise<void>>();
  const kick=(market:UaeMarketId)=>{let scheduler=drains.get(market);if(!scheduler){scheduler=createDrainScheduler(()=>drain(market));drains.set(market,scheduler);}const job=scheduler();activeDrains.set(market,job);void job.catch(()=>{}).finally(()=>{if(activeDrains.get(market)===job)activeDrains.delete(market);});};
  const watch=async(market:UaeMarketId,tabId:number,sessionId:string)=>browser.tabs.sendMessage(tabId,{type:'fas/uae-listing-watch',market,sessionId},{frameId:0}).catch(()=>false);

  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    const m=raw as {type?:string;market?:UaeMarketId;sessionId?:string;sourceUrl?:string;tabId?:number;replace?:boolean;candidates?:UaeProduct[]};
    if(m.type==='fas/uae-candidates'){
      const market=uaeListingMarket(sender.url??'');
      if(sender.frameId!==0||sender.tab?.id==null||!market||market!==m.market||!m.sessionId||!Array.isArray(m.candidates)||
        uaeListingMarket(m.sourceUrl??'')!==market||new URL(sender.url!).pathname!==new URL(m.sourceUrl!).pathname){reply({accepted:[]});return;}
      void serialize(async()=>{
        const s=await get(market);if(!s?.active||s.paused||s.id!==m.sessionId||s.sourceTabId!==sender.tab!.id)return {accepted:[] as string[]};
        const pending=s.tasks.filter(t=>t.state==='pending').length,capacity=Math.max(0,500-pending);
        const merged=mergeUaeCandidates(s,m.candidates!.slice(0,capacity),'https://'+new URL(sender.url!).host+new URL(sender.url!).pathname);
        if(merged.session.tasks.length!==s.tasks.length){await write(merged.session);kick(market);}
        return {accepted:merged.accepted};
      }).then(reply,()=>reply({accepted:[]}));return true;
    }
    if(!['fas/uae-start','fas/uae-add','fas/uae-stop','fas/uae-pause','fas/uae-resume','fas/uae-clear'].includes(m.type??''))return;
    if(!sender.url?.startsWith(browser.runtime.getURL('/'))){reply({error:'FORBIDDEN'});return;}
    const run=async()=>{
      if(!m.market||!Object.hasOwn(UAE_MARKETS,m.market))throw Error('UNKNOWN_MARKET');
      const market=m.market,tabId=m.tabId,tab=tabId==null?undefined:await browser.tabs.get(tabId).catch(()=>undefined);
      if(m.type==='fas/uae-start'){
        if(!tab?.url||uaeListingMarket(tab.url)!==market)throw Error('OPEN_A_SUPPORTED_LISTING');
        const started=await serialize(async()=>{
          const old=await get(market);if(old?.active)throw Error('RECORDING_ALREADY_ACTIVE');
          if(old&&(old.products.length||old.tasks.length)&&!m.replace)throw Error('CONFIRM_REPLACE');
          const next:UaeSession={id:crypto.randomUUID(),market,active:true,paused:false,startedAt:new Date().toISOString(),stoppedAt:null,sourceTabId:tabId!,sourceUrl:new URL(tab!.url!).origin+new URL(tab!.url!).pathname,products:[],tasks:[],nextRequestAt:0,consecutiveFailures:0,lastError:null};await write(next);return next;
        });
        await watch(market,tabId!,started.id);return {session:started};
      }
      const current=await get(market);if(!current)return {session:null};
      if(m.type==='fas/uae-add'){
        if(!tab?.url||uaeListingMarket(tab.url)!==market)throw Error('OPEN_A_SUPPORTED_LISTING');
        const previous=await get(market);if(previous?.sourceTabId!==tabId)await browser.tabs.sendMessage(previous!.sourceTabId,{type:'fas/uae-listing-stop'},{frameId:0}).catch(()=>{});
        await serialize(async()=>{const s=await get(market);if(s?.active)await write({...s,sourceTabId:tabId!,sourceUrl:new URL(tab!.url!).origin+new URL(tab!.url!).pathname});});
        const latest=await get(market);if(latest?.active&&!latest.paused)await watch(market,tabId!,latest.id);return {session:await get(market)};
      }
      if(m.type==='fas/uae-pause')await serialize(async()=>{const s=await get(market);if(s?.active)await write({...s,paused:true,lastError:null});});
      else if(m.type==='fas/uae-resume'){
        if(tab?.url&&(uaeListingMarket(tab.url)===market||uaeProductKey(tab.url,market)))await serialize(async()=>{const s=await get(market);if(s)await write({...s,sourceTabId:tabId!,sourceUrl:uaeListingMarket(tab!.url!)?new URL(tab!.url!).origin+new URL(tab!.url!).pathname:s.sourceUrl,active:true,paused:false,stoppedAt:null,consecutiveFailures:0,lastError:null,tasks:s.tasks.map(t=>t.state==='failed'?{...t,state:'pending',error:undefined}:t)});});
        else await serialize(async()=>{const s=await get(market);if(s)await write({...s,active:true,paused:false,stoppedAt:null,consecutiveFailures:0,lastError:null,tasks:s.tasks.map(t=>t.state==='failed'?{...t,state:'pending',error:undefined}:t)});});
        const latest=await get(market);if(latest?.active&&!latest.paused){if(tab?.url&&uaeListingMarket(tab.url)===market)await watch(market,tabId!,latest.id);kick(market);}
      }else if(m.type==='fas/uae-stop'){
        await serialize(async()=>{const s=await get(market);if(s?.active)await write({...s,active:false,paused:false,stoppedAt:new Date().toISOString()});});
        await activeDrains.get(market)?.catch(()=>{});
      }
      else if(m.type==='fas/uae-clear'){if(current.active)throw Error('STOP_RECORDING_FIRST');await browser.storage.local.remove(key(market));}
      return {session:await get(market)};
    };
    void run().then(reply,e=>reply({error:String((e as Error).message??e)}));return true;
  });
  void (async()=>{for(const market of Object.keys(UAE_MARKETS) as UaeMarketId[]){const s=await get(market);if(s?.active&&!s.paused)kick(market);}})().catch(()=>{});
}
