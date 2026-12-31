import {assertRecordingTarget} from './recording-control-target';
import {authorizeRuntimeMessage,parseRuntimeMessage} from './runtime-rpc';
import {claimablePending,claimPending,ownsPending,releasePending,jobGeneration,nextJobGeneration,createTaskLookup} from './job-engine';
import {registerJobRecovery,needsJobRecovery} from './job-recovery';
import {readRecording,readRecordingSummary,writeRecording,patchRecordingTaskLease} from './recording-repository';
import {createSerialExecutor} from './serial-executor';
import {activateFullMode} from './commerce-mode';
import {browser} from 'wxt/browser';
import {createDrainScheduler} from './drain-scheduler';
import {changeUaeListing,completeUaeTask,mergeUaeCandidates,recordUaeVisit,retailDetailMatches,sameUaeGeneration,uaeSourceCompatible,type UaeSession,type UaeTask,type UaeCaptureMode} from './uae-session-model';
import {logDiagnostic,type DiagnosticCode,type DiagnosticInput} from './diagnostics';
import {UAE_MARKETS,uaeListingMarket,uaeProductKey,type UaeMarketId,type UaeProduct} from './uae-marketplaces';
import {fetchUaeTab,watchUaeListingTab} from './pipeline';
import type {UaeFetchResult} from './uae-listing-content';

const key=(market:UaeMarketId)=>'uaeSession:'+market;
const markets=Object.keys(UAE_MARKETS) as UaeMarketId[];
const UAE_DIAGNOSTIC_SITE:Record<UaeMarketId,DiagnosticInput['site']>={
  amazon:'Amazon AE',noon:'Noon',carrefour:'Carrefour',sharafdg:'Sharaf DG',
  virgin:'Virgin Megastore',jumbo:'Jumbo',emax:'Emax',yandexmarket:'Yandex Market',
  lavka:'Yandex Lavka',ggsel:'GGsel',plati:'Plati.market',dns:'DNS',
  citilink:'Citilink',perekrestok:'Perekrestok',vkusvill:'VkusVill',ulybka:'Ulybka Radugi',
};
const uaeSite=(market:UaeMarketId)=>UAE_DIAGNOSTIC_SITE[market]??'Export';
const uaeErrorCode=(error:string,blocked:boolean):DiagnosticCode=>{
  if(blocked)return 'BLOCKED';
  if(error==='DETAILS_MISSING'||error==='IDENTITY_MISMATCH'||error==='TIMEOUT'||error==='NETWORK_ERROR'||error==='HTTP_ERROR'||error==='RATE_LIMIT')return error;
  if(error==='SOURCE_TAB_CLOSED'||error==='SOURCE_TAB_UNAVAILABLE')return 'TAB_UNAVAILABLE';
  return 'FAILED';
};
export const getUaeSession=(market:UaeMarketId)=>readRecording<UaeSession>(key(market));
export function summarizeUae(s:UaeSession){return {products:s.products.length,details:s.products.filter(p=>p.source==='product').length,pending:s.tasks.filter(t=>t.state==='pending').length,failed:s.tasks.filter(t=>t.state==='failed').length};}
const sourcePath=(url:string)=>{const u=new URL(url);return u.origin+u.pathname;};
const nextGeneration=nextJobGeneration;

export function installUaeRecording(){
  const serialize=createSerialExecutor(),owner=crypto.randomUUID(),lookup=createTaskLookup<UaeTask>(t=>t.key);
  const write=(s:UaeSession,notify=true)=>writeRecording(key(s.market),s,notify);
  const get=getUaeSession;
  const pauseSource=(s:UaeSession,error:string)=>serialize(async()=>{
    const current=await get(s.market);
    if(sameUaeGeneration(current,s)){
      await write({...current,paused:true,lastError:error,generation:nextGeneration(current)});
      void logDiagnostic({site:uaeSite(s.market),stage:'lifecycle',code:uaeErrorCode(error,false),tabId:s.sourceTabId,taskId:s.id});
    }
  });
  const stopWatcher=(tabId:number)=>browser.tabs.sendMessage(tabId,{type:'fas/uae-listing-stop'},{frameId:0}).catch(()=>{});
  const attach=async(s:UaeSession)=>{
    if(!sameUaeGeneration(await get(s.market),s))return;
    const tab=await browser.tabs.get(s.sourceTabId).catch(()=>undefined);
    if(!tab?.url||tab.discarded){await pauseSource(s,'SOURCE_TAB_CLOSED');return;}
    if(!uaeSourceCompatible(s,tab.url)){await pauseSource(s,'OPEN_A_STORE_LISTING_TO_CONTINUE');return;}
    if(uaeListingMarket(tab.url)===s.market||(s.market==='lavka'&&s.mode==='manual'&&uaeProductKey(tab.url,s.market))){
      const watching=await watchUaeListingTab(s.sourceTabId,s.market,s.id,s.mode).catch(()=>false);
      if(!watching){await pauseSource(s,'SOURCE_TAB_UNAVAILABLE');return;}
    }
    if(sameUaeGeneration(await get(s.market),s))kick(s.market);
  };
  async function drain(market:UaeMarketId){
    while(true){
      const s=await get(market);if(!s?.active||s.paused||s.mode==='manual'||s.listingEnabled===false)return;
      const generation=jobGeneration(s);
      const at=Date.now(),task=s.tasks.find(t=>claimablePending(t,generation,at));if(!task)return;
      const tab=await browser.tabs.get(s.sourceTabId).catch(()=>undefined);
      if(!tab?.url||tab.discarded){await pauseSource(s,'SOURCE_TAB_CLOSED');return;}
      if(!uaeSourceCompatible(s,tab.url)){await pauseSource(s,'OPEN_A_STORE_LISTING_TO_CONTINUE');return;}
      const waitMs=(s.nextRequestAt??0)-Date.now();if(waitMs>0)await new Promise(r=>setTimeout(r,Math.min(waitMs,1500)));
      const permit=await serialize(async()=>{
        const now=await get(market);
        const item=lookup(now?.tasks,task.key);
        if(!sameUaeGeneration(now,s)||!item||!claimablePending(item,generation,Date.now()))return null;
        if((now.nextRequestAt??0)>Date.now())return null;
        const claim=claimPending(item,generation,owner,Date.now());
        await patchRecordingTaskLease(key(market),now,item,claim.lease,Date.now()+1500);
        return {run:now,claim};
      });
      if(!permit)return;
      const release=()=>serialize(async()=>{
        const current=await get(market);if(!sameUaeGeneration(current,permit.run))return;
        const item=lookup(current.tasks,task.key);if(!item)return;
        const next=releasePending(item,permit.claim,generation);
        if(next!==item)await patchRecordingTaskLease(key(market),current,item,next.lease);
      });
      try{
      const started=Date.now();
      let result:UaeFetchResult;let timeout:ReturnType<typeof setTimeout>|undefined;
      try{
        result=await Promise.race([fetchUaeTab(permit.run.sourceTabId,market,task.url),new Promise<UaeFetchResult>(resolve=>{timeout=setTimeout(()=>resolve({error:'SOURCE_TAB_UNAVAILABLE'}),20000);})]);
      }catch{result={error:'SOURCE_TAB_UNAVAILABLE'};}
      finally{clearTimeout(timeout);}
      const product=result?.product,valid=!!product&&retailDetailMatches(permit.run,task.key,product);
      await serialize(async()=>{
        const current=await get(market);
        // A stopped, paused, replaced or moved recording must not be changed by an old reply.
        if(!sameUaeGeneration(current,permit.run)||!ownsPending(lookup(current.tasks,task.key),permit.claim,generation,Date.now()))return;
        if(valid){
          await write(completeUaeTask(current,task.url,product!));
          void logDiagnostic({site:uaeSite(market),stage:'queue-result',code:'OK',tabId:permit.run.sourceTabId,taskId:permit.run.id,durationMs:Date.now()-started});
          return;
        }
        const error=result?.error??(product?'IDENTITY_MISMATCH':'DETAILS_MISSING'),failures=current.consecutiveFailures+1,blocked=!!result?.blocked||result?.status===403||result?.status===429||error==='SOURCE_TAB_UNAVAILABLE'||error==='ORIGIN_MISMATCH';
        const paused=blocked||failures>=4;
        await write({...current,consecutiveFailures:failures,lastError:error,paused,generation:paused?nextGeneration(current):current.generation,
          tasks:current.tasks.map(t=>t.key===task.key?{...t,state:'failed' as const,error,lease:undefined}:t)});
        void logDiagnostic({site:uaeSite(market),stage:'queue-result',code:uaeErrorCode(error,blocked),tabId:permit.run.sourceTabId,taskId:permit.run.id,durationMs:Date.now()-started,...(result?.status?{httpStatus:result.status}:{})});
      });
      if(!sameUaeGeneration(await get(market),permit.run))return;
      }finally{await release();}
    }
  }
  const drains=new Map<UaeMarketId,ReturnType<typeof createDrainScheduler>>();
  function kick(market:UaeMarketId){
    let scheduler=drains.get(market);if(!scheduler){scheduler=createDrainScheduler(()=>drain(market));drains.set(market,scheduler);}
    void scheduler().catch(async()=>{
      const s=await get(market);if(s?.active&&!s.paused)await pauseSource(s,'QUEUE_ERROR');
    }).catch(()=>{});
  }

  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    const parsed=parseRuntimeMessage('uaeSession',raw);
    if(!parsed)return;
    if(!authorizeRuntimeMessage('uaeSession',parsed,sender,browser.runtime.getURL('/'),browser.runtime.id)){
      const type=(parsed as {type?:string}).type;reply(type==='fas/uae-candidates'?{accepted:[]}:type==='fas/uae-visited'?{accepted:false}:{error:'FORBIDDEN'});return;
    }
    const m=parsed as {type?:string;market?:UaeMarketId;sessionId?:string;sourceUrl?:string;tabId?:number;replace?:boolean;enabled?:boolean;mode?:UaeCaptureMode;product?:UaeProduct;candidates?:UaeProduct[]};
    if(m.type==='fas/uae-visited'){
      const productUrl=uaeProductKey(sender.url??'','lavka');
      if(sender.frameId!==0||sender.tab?.id==null||m.market!=='lavka'||!m.sessionId||!productUrl||!m.product||m.product.source!=='product'||uaeProductKey(m.product.url,'lavka')!==productUrl){reply({accepted:false});return;}
      void serialize(async()=>{
        const s=await get('lavka');
        if(!s?.active||s.paused||s.id!==m.sessionId||s.sourceTabId!==sender.tab!.id||!uaeSourceCompatible(s,productUrl))return {accepted:false};
        const next=recordUaeVisit(s,m.product!);if(next===s)return {accepted:false};
        await write(next);return {accepted:true};
      }).then(reply,()=>reply({accepted:false}));return true;
    }
    if(m.type==='fas/uae-candidates'){
      const market=uaeListingMarket(sender.url??'');
      if(sender.frameId!==0||sender.tab?.id==null||!market||market!==m.market||!m.sessionId||!Array.isArray(m.candidates)||
        uaeListingMarket(m.sourceUrl??'')!==market||sourcePath(sender.url!)!==sourcePath(m.sourceUrl!)){reply({accepted:[]});return;}
      void serialize(async()=>{
        const s=await get(market);if(!s?.active||s.paused||s.mode==='manual'||s.listingEnabled===false||s.id!==m.sessionId||s.sourceTabId!==sender.tab!.id||!uaeSourceCompatible(s,sender.url!))return {accepted:[] as string[]};
        const merged=mergeUaeCandidates(s,m.candidates!.slice(0,200),sourcePath(sender.url!));
        if(merged.session.tasks.length!==s.tasks.length){
          await write(merged.session);
          if(merged.accepted.length)void logDiagnostic({site:uaeSite(market),stage:'discover',code:'OK',tabId:sender.tab!.id,taskId:s.id,discovered:merged.accepted.length});
        }
        if(merged.session.tasks.some(t=>t.state==='pending'))kick(market);
        return {accepted:merged.accepted};
      }).then(reply,()=>reply({accepted:[]}));return true;
    }
    if(!['fas/uae-start','fas/uae-add','fas/uae-stop','fas/uae-pause','fas/uae-resume','fas/uae-clear','fas/uae-listing-mode','fas/uae-queue-clear'].includes(m.type??''))return;
    if(!sender.url?.startsWith(browser.runtime.getURL('/'))){reply({error:'FORBIDDEN'});return;}
    const run=async()=>{
      if(!m.market||!Object.hasOwn(UAE_MARKETS,m.market))throw Error('UNKNOWN_MARKET');
      const market=m.market;
      const command=(m.type?.replace(/^fas\/uae-/,'')==='queue-clear'?'clear':m.type?.replace(/^fas\/uae-/,'')) as DiagnosticInput['command'];
      // Global controls resume from the retained source, not the current unrelated tab.
      const previous=m.type==='fas/uae-resume'&&m.tabId==null?await get(market):null;
      const tabId=m.tabId??previous?.sourceTabId,tab=tabId==null?undefined:await browser.tabs.get(tabId).catch(()=>undefined);
      const change=await serialize(async()=>{
        const old=await get(market);
        if(m.type==='fas/uae-start'){
          const mode:UaeCaptureMode=market==='lavka'&&m.mode==='manual'?'manual':'auto';
          if(!tab?.url||(uaeListingMarket(tab.url)!==market&&!(market==='lavka'&&mode==='manual'&&uaeProductKey(tab.url,market))))throw Error('OPEN_A_SUPPORTED_LISTING');
          if(old?.active)throw Error('RECORDING_ALREADY_ACTIVE');
          if(old&&(old.products.length||old.tasks.length)&&!m.replace)throw Error('CONFIRM_REPLACE');
          const next:UaeSession={id:crypto.randomUUID(),market,mode,active:true,paused:false,listingEnabled:true,startedAt:new Date().toISOString(),stoppedAt:null,sourceTabId:tabId!,sourceUrl:sourcePath(tab.url),products:[],tasks:[],generation:0,nextRequestAt:0,consecutiveFailures:0,lastError:null};
          await write(next);return {old,next,attach:true,stop:false};
        }
        if(m.type==='fas/uae-listing-mode'||m.type==='fas/uae-queue-clear'){
          if(!old||old.id!==m.sessionId)throw Error('RECORDING_CHANGED');
          const clear=m.type==='fas/uae-queue-clear';
          if(!clear&&!old.active)throw Error('START_RECORDING_FIRST');
          const enable=!clear&&m.enabled===true;
          const next=changeUaeListing(old,clear?'clear':enable?'on':'off');
          // Opting in from another listing is an explicit source change.
          if(enable && tabId!=null && tab?.url && uaeListingMarket(tab.url)===market && uaeSourceCompatible(old,tab.url)){
            next.sourceTabId=tabId;
            next.sourceUrl=sourcePath(tab.url);
          }
          await write(next);
          // The storage listener detaches observers on disable or source change.
          return {old,next,attach:enable&&!next.paused,stop:false};
        }
        if(m.type==='fas/uae-stop')assertRecordingTarget(old,m.sessionId);
        if(!old)return null;
        if(m.type==='fas/uae-clear'){
          if(old.active)throw Error('STOP_RECORDING_FIRST');
          await writeRecording(key(market),null);return {old,next:null,attach:false,stop:true};
        }
        let next=old,reattach=false,stop=false;
        if(m.type==='fas/uae-add'||m.type==='fas/uae-resume'){
          if(!tab?.url||!uaeSourceCompatible(old,tab.url)||(m.type==='fas/uae-add'&&uaeListingMarket(tab.url)!==market))throw Error('OPEN_A_STORE_LISTING_TO_CONTINUE');
          if(m.type==='fas/uae-add'&&!old.active)throw Error('START_RECORDING_FIRST');
          const resume=m.type==='fas/uae-resume';
          next={...old,sourceTabId:tabId!,sourceUrl:uaeListingMarket(tab.url)===market?sourcePath(tab.url):old.sourceUrl,generation:nextGeneration(old),
            ...(resume?{active:true,paused:false,listingEnabled:old.active?old.listingEnabled:true,stoppedAt:null,consecutiveFailures:0,lastError:null,tasks:old.tasks.map(t=>t.state==='failed'?{...t,state:'pending' as const,error:undefined,lease:undefined}:t)}:{})};
          reattach=next.active&&!next.paused&&next.listingEnabled!==false;stop=old.sourceTabId!==next.sourceTabId;
        }else if(m.type==='fas/uae-pause'&&old.active){
          next={...old,paused:true,lastError:null,generation:nextGeneration(old)};stop=true;
        }else if(m.type==='fas/uae-stop'&&old.active){
          next={...old,active:false,paused:false,stoppedAt:new Date().toISOString(),generation:nextGeneration(old)};stop=true;
        }
        if(next!==old)await write(next);
        return {old,next,attach:reattach,stop};
      });
      if(change?.stop&&change.old)void stopWatcher(change.old.sourceTabId);
      if(change?.attach&&change.next)await attach(change.next);
      const session=await get(market);if(m.type==='fas/uae-stop')assertRecordingTarget(session,m.sessionId);
      void logDiagnostic({site:uaeSite(market),stage:'control',code:'OK',command,tabId,taskId:session?.id??change?.old?.id});
      return {session};
    };
    void (m.market&&Object.hasOwn(UAE_MARKETS,m.market)&&["fas/uae-start","fas/uae-resume"].includes(m.type??'')?activateFullMode(m.market,run):run()).then(reply,e=>reply({error:String((e as Error).message??e)}));return true;
  });
  const visitSources=async(tabId?:number,closed=false)=>{
    for(const market of markets){
      const s=await get(market);
      if(!s?.active||s.paused||s.listingEnabled===false||(tabId!==undefined&&s.sourceTabId!==tabId))continue;
      if(closed)await pauseSource(s,'SOURCE_TAB_CLOSED');else await attach(s);
    }
  };
  browser.tabs.onRemoved.addListener(tabId=>void visitSources(tabId,true).catch(()=>{}));
  browser.tabs.onUpdated.addListener((tabId,change)=>{
    if(change.status==='complete')void visitSources(tabId).catch(()=>{});
  });
  void visitSources().catch(()=>{});
  for(const market of markets)registerJobRecovery(key(market),async()=>{const s=await readRecordingSummary(key(market)),active=needsJobRecovery(s);if(active&&s?.pending)kick(market);return active;});
}
