import {recordingSignal} from './recording-signal';
import {browser} from 'wxt/browser';
import {FAST_BATCH,FAST_LIMIT,fastKey,fastListingMarket,fastScopeHash,scanFastListing,type FastRow,type FastSession} from './fast-listing';
import type {MarketId} from './marketplaces';

export interface FastProbe {market:MarketId;scopeHash:string;sourceUrl:string}
export async function probeFastListing():Promise<FastProbe|null>{
  const url=location.href,market=fastListingMarket(url),scopeHash=await fastScopeHash(url);
  return market&&scopeHash&&location.href===url?{market,scopeHash,sourceUrl:location.origin+location.pathname}:null;
}
export function createFastListingWatcher(){
  let stop=()=>{},flush=async()=>false,current='';
  return {stop:()=>stop(),flush:()=>flush(),async watch(session:Pick<FastSession,'id'|'market'|'scopeHash'|'generation'>){
    const probe=await probeFastListing();
    if(!probe||probe.market!==session.market||probe.scopeHash!==session.scopeHash)return false;
    const identity=session.id+':'+session.generation;
    if(identity===current)return true;
    stop();current=identity;
    let stopped=false,closing=false,timer:ReturnType<typeof setTimeout>|undefined,interval:ReturnType<typeof setInterval>|undefined;
    let inFlight:Promise<boolean>|undefined,passUrl=location.href,passId=crypto.randomUUID();
    let position=0;
    const seen=new Set<string>(),pending=new Map<string,FastRow>();
    async function scan():Promise<boolean>{
      if(stopped)return false;
      const startUrl=location.href,p=await probeFastListing();
      if(stopped)return false;
      if(!p||p.market!==session.market||p.scopeHash!==session.scopeHash){
        await browser.runtime.sendMessage({type:'fas/fast-source-changed',market:session.market,sessionId:session.id,generation:session.generation,scopeHash:session.scopeHash}).catch(()=>{});
        stop();return false;
      }
      if(startUrl!==passUrl){passUrl=startUrl;passId=crypto.randomUUID();position=0;}
      for(const row of scanFastListing(document,startUrl,passId)){
        if(seen.size+pending.size>=FAST_LIMIT)break;
        if(!seen.has(row.key)&&!pending.has(row.key))pending.set(row.key,{...row,captureSource:{...row.captureSource,position:++position}});
      }
      // Preserve buffered rows even if virtual scrolling removes them.
      // Only acknowledge durable background writes, not receipt of a message.
      while(!stopped&&pending.size){
        const first=pending.values().next().value as FastRow;
        const batch=[...pending.values()].filter(r=>r.captureSource.sourceUrl===first.captureSource.sourceUrl).slice(0,FAST_BATCH);
        const result=await browser.runtime.sendMessage({type:'fas/fast-observed',market:session.market,sessionId:session.id,generation:session.generation,scopeHash:session.scopeHash,rows:batch}) as {accepted?:string[];limit?:boolean}|undefined;
        const submitted=new Set(batch.map(row=>row.key));
        for(const key of result?.accepted??[])if(submitted.has(key)&&pending.delete(key))seen.add(key);
        if(result?.limit){stop();return false;}
        if(!result?.accepted?.length)return false;
        // Continue draining the already observed batch buffer. Each batch
        // is independently acknowledged; avoid rescanning large grids per batch.
      }
      return pending.size===0;
    }
    const run=()=>{if(inFlight)return inFlight;inFlight=scan().catch(()=>false).finally(()=>{inFlight=undefined;});return inFlight;};
    const schedule=()=>{if(stopped||closing||timer)return;timer=setTimeout(()=>{timer=undefined;void run();},350);};
    const observer=new MutationObserver(schedule);observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['href','data-nm-id','data-zone-data','data-index']});
    const changed=(changes:Record<string,{newValue?:unknown}>,area:string)=>{
      const change=changes[recordingSignal(fastKey(session.market))];if(area!=='local'||!change)return;
      const s=change.newValue as Pick<FastSession,'active'|'paused'|'id'|'generation'>|undefined;
      if(!s?.active||s.paused||s.id!==session.id||s.generation!==session.generation)stop();
    };
    browser.storage.onChanged.addListener(changed);window.addEventListener('scroll',schedule,{passive:true});
    interval=setInterval(schedule,1800);
    stop=()=>{if(stopped)return;stopped=true;current='';clearTimeout(timer);clearInterval(interval);observer.disconnect();browser.storage.onChanged.removeListener(changed);window.removeEventListener('scroll',schedule);};
    flush=async()=>{if(stopped)return false;closing=true;clearTimeout(timer);await inFlight;const ok=await run();stop();return ok;};
    void run();return true;
  }};
}

