import {waitForRecovery} from './recovery-runtime';
import {browser} from 'wxt/browser';
import {marketplaces,type MarketId} from './marketplaces';
import {FAST_BATCH,FAST_BYTES,fastKey,fastListingMarket,fastScopeHash,mergeFastRows,normalizeFastSession,type FastRow,type FastSession} from './fast-listing';
import {assertFastModeAllowed,withCommerceModeLock} from './commerce-mode';
import {probeFastTab,watchFastTab,flushFastTab} from './pipeline';

const markets=Object.keys(marketplaces) as MarketId[];
export async function getFastSession(market:MarketId):Promise<FastSession|null>{
  await waitForRecovery();
  const s=(await browser.storage.local.get(fastKey(market)))[fastKey(market)] as FastSession|undefined;
  return s?normalizeFastSession(s):null;
}
const write=(s:FastSession)=>browser.storage.local.set({[fastKey(s.market)]:s});
const next=(s:FastSession)=>s.generation+1;
function isMarket(value:unknown):value is MarketId{return typeof value==='string'&&Object.hasOwn(marketplaces,value);}
export function installFastListingRecording(){
  let serial:Promise<unknown>=Promise.resolve(),controls:Promise<unknown>=Promise.resolve();
  const serialize=<T>(fn:()=>Promise<T>)=>{const job=serial.then(fn);serial=job.catch(()=>{});return job;};
  const command=<T>(fn:()=>Promise<T>)=>{const job=controls.then(fn);controls=job.catch(()=>{});return job;};
  const pause=(s:FastSession,error:string)=>serialize(async()=>{
    const now=await getFastSession(s.market);if(now?.active&&now.id===s.id&&now.generation===s.generation)await write({...now,paused:true,generation:next(now),lastError:error});
  });
  const attach=async(s:FastSession)=>{
    if(!s.active||s.paused)return;
    const tab=await browser.tabs.get(s.sourceTabId).catch(()=>undefined);
    if(!tab||tab.discarded){await pause(s,'SOURCE_TAB_UNAVAILABLE');return;}
    const probe=await probeFastTab(s.sourceTabId).catch(()=>null);
    if(!probe||probe.market!==s.market||probe.scopeHash!==s.scopeHash){await pause(s,'SOURCE_CHANGED_OR_UNAVAILABLE');return;}
    const now=await getFastSession(s.market);if(!now?.active||now.paused||now.id!==s.id||now.generation!==s.generation)return;
    if(!await watchFastTab(s.sourceTabId,s).catch(()=>false))await pause(s,'SOURCE_TAB_UNAVAILABLE');
  };
  browser.runtime.onMessage.addListener((raw:unknown,sender,reply)=>{
    if(!raw||typeof raw!=='object')return;
    const m=raw as {type?:string;market?:MarketId;sessionId?:string;generation?:number;scopeHash?:string;rows?:FastRow[];tabId?:number;replace?:boolean};
    if(!m.type?.startsWith('fas/fast-')||!isMarket(m.market))return;
    const market=m.market;
    if(m.type==='fas/fast-observed'||m.type==='fas/fast-source-changed'){
      if(sender.frameId!==0||sender.tab?.id==null||!sender.url){reply({accepted:[]});return;}
      void serialize(async()=>{
        const s=await getFastSession(market);
        if(!s?.active||s.paused||s.id!==m.sessionId||s.generation!==m.generation||s.sourceTabId!==sender.tab!.id)return {accepted:[]};
        const url=sender.url!;
        if(m.type==='fas/fast-source-changed'||fastListingMarket(url)!==market||await fastScopeHash(url)!==s.scopeHash||m.scopeHash!==s.scopeHash){
          await write({...s,paused:true,generation:next(s),lastError:'SOURCE_CHANGED'});return {accepted:[]};
        }
        // Reject delayed messages from a previous document or different tab.
        const tab=await browser.tabs.get(s.sourceTabId).catch(()=>undefined);
        if(!tab||tab.url&&await fastScopeHash(tab.url)!==s.scopeHash)return {accepted:[]};
        if(!Array.isArray(m.rows)||m.rows.length>FAST_BATCH||JSON.stringify(m.rows).length>1024*1024)return {accepted:[]};
        const source=new URL(url),merged=mergeFastRows(s,m.rows,source.origin+source.pathname);
        if(merged.session!==s||merged.limit){
          if(new TextEncoder().encode(JSON.stringify(merged.session)).length>FAST_BYTES){
            await write({...s,paused:true,generation:next(s),lastError:'LISTING_STORAGE_LIMIT'});return {accepted:[],limit:true};
          }
          try{await write(merged.limit?{...merged.session,paused:true,generation:next(s),lastError:'LISTING_ITEM_LIMIT'}:merged.session);}
          catch{await write({...s,paused:true,generation:next(s),lastError:'STORAGE_ERROR'}).catch(()=>{});return {accepted:[],limit:true};}
        }
        return {accepted:merged.accepted,limit:merged.limit};
      }).then(reply,()=>reply({accepted:[]}));return true;
    }
    if(!['fas/fast-start','fas/fast-resume','fas/fast-append','fas/fast-pause','fas/fast-stop','fas/fast-clear'].includes(m.type))return;
    if(!sender.url?.startsWith(browser.runtime.getURL('/'))){reply({error:'FORBIDDEN'});return;}
    const run=async()=>{
      if(m.type==='fas/fast-start'||m.type==='fas/fast-resume'||m.type==='fas/fast-append'){
        return withCommerceModeLock(market,async()=>{
          await assertFastModeAllowed(market);
          const old=await getFastSession(market),tabId=m.tabId??old?.sourceTabId;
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
            const previous=await getFastSession(market);
            if(m.type==='fas/fast-start'){
              if(previous?.active)throw Error('RECORDING_ALREADY_ACTIVE');
              if(previous?.rows.length&&!m.replace)throw Error('CONFIRM_REPLACE');
              const value:FastSession={id:crypto.randomUUID(),market,active:true,paused:false,generation:0,startedAt:new Date().toISOString(),stoppedAt:null,sourceTabId:tabId,scopeHash:probe.scopeHash,sourceUrl:probe.sourceUrl,rows:[],lastError:null};
              await write(value);return value;
            }
            if(!previous)throw Error('NO_RECORDING');
            if(m.type!=='fas/fast-append'&&previous.scopeHash!==probe.scopeHash)throw Error('OPEN_ORIGINAL_LISTING_OR_START_NEW');
            if(previous.lastError==='LISTING_ITEM_LIMIT'||previous.lastError==='LISTING_STORAGE_LIMIT')throw Error('EXPORT_AND_START_NEW_RECORDING');
            const value={...previous,active:true,paused:false,generation:next(previous),sourceTabId:tabId,scopeHash:probe.scopeHash,sourceUrl:probe.sourceUrl,stoppedAt:null,lastError:unconfirmed?'PREVIOUS_SCAN_UNCONFIRMED':null};await write(value);return value;
          });
          await attach(s);return {session:await getFastSession(market)};
        });
      }
      const s=await getFastSession(market);if(!s)return {session:null};
      if((m.type==='fas/fast-stop'||m.type==='fas/fast-pause')&&s.active&&!s.paused){
        // Flush the currently loaded DOM before stopping/pausing. Never hold
        // the storage lock: acknowledgement writes need that same lock.
        let timer:ReturnType<typeof setTimeout>|undefined;
        const flushed=await Promise.race([flushFastTab(s.sourceTabId).catch(()=>false),new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),10000);})]).finally(()=>clearTimeout(timer));
        await serialize(async()=>{
          const now=await getFastSession(market);if(now?.id!==s.id||!now.active)return;
          const paused=m.type==='fas/fast-pause';
          await write({...now,active:paused,paused,generation:next(now),stoppedAt:paused?null:new Date().toISOString(),lastError:now.lastError??(flushed?null:'FINAL_SCAN_UNCONFIRMED')});
        });
      }else await serialize(async()=>{
        const now=await getFastSession(market);if(!now)return;
        if(m.type==='fas/fast-clear'){if(now.active)throw Error('STOP_RECORDING_FIRST');await browser.storage.local.remove(fastKey(market));}
        else if(m.type==='fas/fast-stop'&&now.active)await write({...now,active:false,paused:false,generation:next(now),stoppedAt:new Date().toISOString()});
      });
      return {session:await getFastSession(market)};
    };
    void command(run).then(reply,e=>reply({error:String((e as Error).message??e)}));return true;
  });
  const visit=async(tabId?:number,closed=false)=>{
    for(const market of markets){
      const s=await getFastSession(market);if(!s?.active||s.paused||tabId!==undefined&&s.sourceTabId!==tabId)continue;
      if(closed)await pause(s,'SOURCE_TAB_CLOSED');else await attach(s);
    }
  };
  browser.tabs.onRemoved.addListener(id=>void visit(id,true).catch(()=>{}));
  browser.tabs.onUpdated.addListener((id,change)=>{if(change.status==='complete')void visit(id).catch(()=>{});});
  void visit().catch(()=>{});
}

