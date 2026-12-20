import {readRecording,readRecordingSummary,appendFastRecordingRows,patchFastRecording,resetFastRecording} from './recording-repository';
import type {RecordingState,FastMetadataPatch} from './recording-store';
import {createSerialExecutor} from './serial-executor';
import {browser} from 'wxt/browser';
import {marketplaces,type MarketId} from './marketplaces';
import {FAST_BATCH,FAST_BYTES,FAST_LIMIT,fastKey,fastListingMarket,fastScopeHash,validFastRow,type FastRow,type FastSession} from './fast-listing';
import {assertFastModeAllowed,withCommerceModeLock} from './commerce-mode';
import {authorizeRuntimeMessage,parseRuntimeMessage} from './runtime-rpc';
import {probeFastTab,watchFastTab,flushFastTab} from './pipeline';

const markets=Object.keys(marketplaces) as MarketId[];
function isMarket(value:unknown):value is MarketId{return typeof value==='string'&&Object.hasOwn(marketplaces,value);}
export async function getFastSession(market:MarketId):Promise<FastSession|null>{
  return readRecording<FastSession>(fastKey(market));
}
type FastControl=Pick<FastSession,'id'|'market'|'scopeHash'|'generation'|'sourceTabId'|'active'|'paused'>;
type FastState=RecordingState&FastControl;
async function getFastState(market:MarketId):Promise<FastState|null>{
  const s=await readRecordingSummary(fastKey(market));if(!s)return null;
  if(typeof s.scopeHash!=='string'||typeof s.sourceTabId!=='number'||typeof s.generation!=='number')throw Error('RECORDING_STORAGE_INVALID_HEADER');
  return {...s,market,scopeHash:s.scopeHash,sourceTabId:s.sourceTabId,generation:s.generation};
}
const next=(s:Pick<FastSession,'generation'>)=>s.generation+1;
const fence=(s:FastState)=>({id:s.id,generation:s.generation,revision:s.revision});
const patch=(s:FastState,value:FastMetadataPatch)=>patchFastRecording(fastKey(s.market),fence(s),value);
export function installFastListingRecording(){
  const serialize=createSerialExecutor(),command=createSerialExecutor();
  const pauseInLane=async(s:FastControl,error:string)=>{
    const now=await getFastState(s.market);if(now?.active&&now.id===s.id&&now.generation===s.generation)await patch(now,{paused:true,generation:next(now),lastError:error});
  };
  const pause=(s:FastControl,error:string)=>serialize(()=>pauseInLane(s,error));
  const attach=async(s:FastControl)=>{
    if(!s.active||s.paused)return;
    const tab=await browser.tabs.get(s.sourceTabId).catch(()=>undefined);
    if(!tab||tab.discarded){await pause(s,'SOURCE_TAB_UNAVAILABLE');return;}
    const probe=await probeFastTab(s.sourceTabId).catch(()=>null);
    if(!probe||probe.market!==s.market||probe.scopeHash!==s.scopeHash){await pause(s,'SOURCE_CHANGED_OR_UNAVAILABLE');return;}
    const now=await getFastState(s.market);if(!now?.active||now.paused||now.id!==s.id||now.generation!==s.generation)return;
    if(!await watchFastTab(s.sourceTabId,s).catch(()=>false))await pause(s,'SOURCE_TAB_UNAVAILABLE');
  };
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    const parsed=parseRuntimeMessage('fastListing',raw);
    if(!parsed)return;
    if(!authorizeRuntimeMessage('fastListing',parsed,sender,browser.runtime.getURL('/'),browser.runtime.id)){
      reply(['fas/fast-observed','fas/fast-source-changed'].includes((parsed as {type?:string}).type??'')?{accepted:[]}:{error:'FORBIDDEN'});return;
    }
    const m=parsed as {type:string;market?:MarketId;sessionId?:string;generation?:number;scopeHash?:string;rows?:FastRow[];tabId?:number;replace?:boolean};
    if(!isMarket(m.market))return;
    const market=m.market;
    if(m.type==='fas/fast-observed'||m.type==='fas/fast-source-changed'){
      if(sender.frameId!==0||sender.tab?.id==null||!sender.url){reply({accepted:[]});return;}
      void serialize(async()=>{
        const s=await getFastState(market);
        if(!s?.active||s.paused||s.id!==m.sessionId||s.generation!==m.generation||s.sourceTabId!==sender.tab!.id)return {accepted:[]};
        const url=sender.url!;
        if(m.type==='fas/fast-source-changed'||fastListingMarket(url)!==market||await fastScopeHash(url)!==s.scopeHash||m.scopeHash!==s.scopeHash){
          await pauseInLane(s,'SOURCE_CHANGED');return {accepted:[]};
        }
        // Reject delayed messages from a previous document or different tab.
        const tab=await browser.tabs.get(s.sourceTabId).catch(()=>undefined);
        if(!tab||tab.url&&await fastScopeHash(tab.url)!==s.scopeHash)return {accepted:[]};
        if(!Array.isArray(m.rows)||m.rows.length>FAST_BATCH||new TextEncoder().encode(JSON.stringify(m.rows)).length>1024*1024)return {accepted:[]};
        const source=new URL(url),sourceUrl=source.origin+source.pathname;
        const eligible=m.rows.filter(row=>validFastRow(row,market,sourceUrl));
        try{return await appendFastRecordingRows(fastKey(market),{id:s.id,generation:s.generation,revision:s.revision},eligible,{count:FAST_LIMIT,bytes:FAST_BYTES});}
        catch{await pauseInLane(s,'STORAGE_ERROR').catch(()=>{});return {accepted:[],limit:true};}
      }).then(reply,()=>reply({accepted:[]}));return true;
    }
    if(!['fas/fast-start','fas/fast-resume','fas/fast-append','fas/fast-pause','fas/fast-stop','fas/fast-clear'].includes(m.type))return;
    if(!sender.url?.startsWith(browser.runtime.getURL('/'))){reply({error:'FORBIDDEN'});return;}
    const run=async()=>{
      if(m.type==='fas/fast-start'||m.type==='fas/fast-resume'||m.type==='fas/fast-append'){
        return withCommerceModeLock(market,async()=>{
          await assertFastModeAllowed(market);
          const old=await getFastState(market),tabId=m.tabId??old?.sourceTabId;
          if(tabId==null)throw Error('OPEN_A_SUPPORTED_LISTING');
          const probe=await probeFastTab(tabId).catch(()=>null);
          if(!probe||probe.market!==market)throw Error('OPEN_A_SUPPORTED_LISTING');
          // When switching to another explicit source tab, flush the old
          // observer while its session/generation is still valid.
          let unconfirmed=false;
          if(m.type==='fas/fast-append'&&old?.active&&!old.paused&&old.sourceTabId!==tabId){
            let timer:ReturnType<typeof setTimeout>|undefined;
            const flushed=await Promise.race([flushFastTab(old.sourceTabId).catch(()=>false),new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),5000);})]).finally(()=>clearTimeout(timer));
            unconfirmed=!flushed;
          }
          const s=await serialize(async()=>{
            const previous=await getFastState(market);
            if(m.type==='fas/fast-start'){
              if(previous?.active)throw Error('RECORDING_ALREADY_ACTIVE');
              if(previous?.rowCount&&!m.replace)throw Error('CONFIRM_REPLACE');
              const value:FastSession={id:crypto.randomUUID(),market,active:true,paused:false,generation:0,startedAt:new Date().toISOString(),stoppedAt:null,sourceTabId:tabId,scopeHash:probe.scopeHash,sourceUrl:probe.sourceUrl,rows:[],lastError:null};
              await resetFastRecording(fastKey(market),previous?fence(previous):null,value);return value;
            }
            if(!previous)throw Error('NO_RECORDING');
            if(m.type!=='fas/fast-append'&&previous.scopeHash!==probe.scopeHash)throw Error('OPEN_ORIGINAL_LISTING_OR_START_NEW');
            if(previous.lastError==='LISTING_ITEM_LIMIT'||previous.lastError==='LISTING_STORAGE_LIMIT')throw Error('EXPORT_AND_START_NEW_RECORDING');
            await patch(previous,{active:true,paused:false,generation:next(previous),sourceTabId:tabId,scopeHash:probe.scopeHash,sourceUrl:probe.sourceUrl,stoppedAt:null,lastError:unconfirmed?'PREVIOUS_SCAN_UNCONFIRMED':null});
            const updated=await getFastState(market);if(!updated)throw Error('NO_RECORDING');return updated;
          });
          await attach(s);return {summary:await getFastState(market)};
        });
      }
      const s=await getFastState(market);if(!s)return {summary:null};
      if((m.type==='fas/fast-stop'||m.type==='fas/fast-pause')&&s.active&&!s.paused){
        // Flush the currently loaded DOM before stopping/pausing. Never hold
        // the storage lock: acknowledgement writes need that same lock.
        let timer:ReturnType<typeof setTimeout>|undefined;
        const flushed=await Promise.race([flushFastTab(s.sourceTabId).catch(()=>false),new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),10000);})]).finally(()=>clearTimeout(timer));
        await serialize(async()=>{
          const now=await getFastState(market);if(now?.id!==s.id||!now.active)return;
          const paused=m.type==='fas/fast-pause';
          await patch(now,{active:paused,paused,generation:next(now),stoppedAt:paused?null:new Date().toISOString(),lastError:now.lastError??(flushed?null:'FINAL_SCAN_UNCONFIRMED')});
        });
      }else await serialize(async()=>{
        const now=await getFastState(market);if(!now)return;
        if(m.type==='fas/fast-clear'){if(now.active)throw Error('STOP_RECORDING_FIRST');await resetFastRecording(fastKey(market),fence(now),null);}
        else if(m.type==='fas/fast-stop'&&now.active)await patch(now,{active:false,paused:false,generation:next(now),stoppedAt:new Date().toISOString()});
      });
      // Do not clone the full collection through runtime messaging on stop.
      return {summary:await getFastState(market)};
    };
    void command(run).then(reply,e=>reply({error:String((e as Error).message??e)}));return true;
  });
  const visit=async(tabId?:number,closed=false)=>{
    for(const market of markets){
      const s=await getFastState(market);if(!s?.active||s.paused||tabId!==undefined&&s.sourceTabId!==tabId)continue;
      if(closed)await pause(s,'SOURCE_TAB_CLOSED');else await attach(s);
    }
  };
  browser.tabs.onRemoved.addListener(id=>void visit(id,true).catch(()=>{}));
  // History API navigation may change the URL without a load-complete event.
  // Check the actual tab URL inside the lane so a stale event cannot pause
  // a newly appended or resumed capture. Pagination in the same scope stays active.
  const pauseChangedSource=(tabId:number)=>serialize(async()=>{
    const tab=await browser.tabs.get(tabId).catch(()=>undefined);
    if(!tab?.url)return;
    const scope=await fastScopeHash(tab.url).catch(()=>null);
    for(const market of markets){
      const s=await getFastState(market);
      if(!s?.active||s.paused||s.sourceTabId!==tabId||s.scopeHash===scope)continue;
      const latest=await browser.tabs.get(tabId).catch(()=>undefined);
      if(latest?.url!==tab.url)continue;
      await pauseInLane(s,'SOURCE_CHANGED');
    }
  });
  browser.tabs.onUpdated.addListener((id,change)=>{
    if(change.url)void pauseChangedSource(id).then(()=>change.status==='complete'?visit(id):undefined).catch(()=>{});
    else if(change.status==='complete')void visit(id).catch(()=>{});
  });
  void visit().catch(()=>{});
}

