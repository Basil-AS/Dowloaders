import {browser} from 'wxt/browser';
import {RECOVERY_REQUEST,RECOVERY_RESULT,RECOVERY_BANS,parseRecoveryRequest,recordingKeys,localDataKeys,recoveryStopRecord,recoveryBans,retainedAliCooldown,type RecoveryAction,type RecoveryScope,type RecoveryRequest,type RecoveryResult} from './recovery-model';

const sessionStorage=()=> (browser.storage as unknown as {session?:typeof browser.storage.local}).session;

/** A request is persisted directly by the trusted options page. It does not
 * need a functioning message handler or queue. Reload terminates old workers. */
export async function requestRecovery(action:RecoveryAction,scope:RecoveryScope='all'):Promise<void>{
  const local=browser.storage.local,session=sessionStorage();
  const raw=await session?.get('fasBans').catch(()=>undefined);
  const previous=parseRecoveryRequest((await local.get(RECOVERY_REQUEST))[RECOVERY_REQUEST]);
  const request:RecoveryRequest={version:1,id:crypto.randomUUID(),action,scope,at:Date.now(),bans:recoveryBans(previous?.bans,raw?.fasBans)};
  if(!parseRecoveryRequest(request))throw Error('INVALID_REQUEST');
  await local.set({[RECOVERY_REQUEST]:request});
  browser.runtime.reload();
}
export async function abandonRecovery(){
  // Does not undo any already committed deletion; only cancels remaining work.
  const local=browser.storage.local,values=await local.get([RECOVERY_REQUEST,RECOVERY_BANS]),request=parseRecoveryRequest(values[RECOVERY_REQUEST]),session=sessionStorage();
  const current=await session?.get('fasBans').catch(()=>undefined);
  await local.set({[RECOVERY_BANS]:recoveryBans(values[RECOVERY_BANS],current?.fasBans,request?.bans)});
  await local.remove(RECOVERY_REQUEST);
  browser.runtime.reload();
}
function deleteDatabase(name:'fas-page-cache'|'fas-export-inbox'):Promise<void>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.deleteDatabase(name);
    const timer=setTimeout(()=>reject(Error('DATABASE')),8000);
    const finish=(ok:boolean)=>{clearTimeout(timer);if(ok)resolve();else reject(Error('DATABASE'));};
    req.onsuccess=()=>finish(true);req.onerror=req.onblocked=()=>finish(false);
  });
}
async function storageKeys(){
  const local=browser.storage.local;
  try{if(typeof local.getKeys==='function')return await local.getKeys();}catch{/* old browser fallback */}
  return Object.keys(await local.get(null));
}
async function applyPendingRecovery():Promise<RecoveryResult|undefined>{
  const local=browser.storage.local;
  const raw=await local.get([RECOVERY_REQUEST,RECOVERY_RESULT,RECOVERY_BANS]);
  const request=parseRecoveryRequest(raw[RECOVERY_REQUEST]),session=sessionStorage();
  // Restore known restrictions even when cancelling or reopening a failed
  // request; storage.session can be cleared by extension reload.
  if(session&&(request||raw[RECOVERY_BANS]!==undefined)){
    const current=await session.get('fasBans');
    await session.set({fasBans:recoveryBans(current.fasBans,request?.bans,raw[RECOVERY_BANS])});
    if(raw[RECOVERY_BANS]!==undefined)await local.remove(RECOVERY_BANS);
  }
  if(raw[RECOVERY_REQUEST]===undefined)return;
  if(!request){
    const result:RecoveryResult={id:'invalid',status:'failed',at:Date.now(),stopped:0,removed:0,error:'INVALID_REQUEST'};
    await local.set({[RECOVERY_RESULT]:result});return result;
  }
  const previous=raw[RECOVERY_RESULT] as RecoveryResult|undefined;
  if(previous?.id===request.id&&(previous.status==='done'||previous.status==='failed')){
    // A worker wake must never replay a completed wipe or automatically
    // retry a partially failed one. The user explicitly retries/cancels.
    if(previous.status==='done')await local.remove(RECOVERY_REQUEST);
    return previous;
  }
  const result:RecoveryResult={id:request.id,status:'done',at:Date.now(),stopped:0,removed:0};
  try{
    if(session)await session.remove(['fasPhases','fasRecentWebTab']);
    const keys=recordingKeys(),records=await local.get([...keys,'priceBlock:AliExpress']);
    const remove=request.action==='stop'?[]:recordingKeys(request.scope).filter(key=>Object.hasOwn(records,key));
    if(request.action==='reset-local')remove.push(...localDataKeys(await storageKeys()));
    const removed=new Set(remove),updates:Record<string,unknown>={};
    // Preserve an AliExpress Retry-After before deleting its session.
    const cooldown=retainedAliCooldown(records.aliSession,records['priceBlock:AliExpress'],result.at);
    if(cooldown!==null&&cooldown!==records['priceBlock:AliExpress'])await local.set({'priceBlock:AliExpress':cooldown});
    // Free space before rewriting retained sessions. This also handles a
    // malformed selected session without needing to interpret its payload.
    if(removed.size){await local.remove([...removed]);result.removed=removed.size;}
    for(const key of keys){
      if(removed.has(key))continue;
      const stopped=recoveryStopRecord(key,records[key],result.at);
      if(stopped){updates[key]=stopped;result.stopped++;}
    }
    if(Object.keys(updates).length)await local.set(updates);
    if(request.action==='reset-local'){
      // Both databases belong exclusively to this extension; never operate
      // on website storage, cookies, downloads, or other origins.
      await deleteDatabase('fas-page-cache');
      await deleteDatabase('fas-export-inbox');
    }
    await local.set({[RECOVERY_RESULT]:result});
    await local.remove(RECOVERY_REQUEST);
    return result;
  }catch(error){
    const failed:RecoveryResult={...result,status:'failed',error:error instanceof Error&&error.message==='DATABASE'?'DATABASE':'STORAGE'};
    await local.set({[RECOVERY_RESULT]:failed}).catch(()=>{});
    return failed;
  }
}
let startup:Promise<RecoveryResult|undefined>=Promise.resolve(undefined);
/** Called only from the background entrypoint, before any provider starts.
 * Listeners remain registered synchronously for MV3 wake-up events. */
export function initializeRecovery(){
  startup=applyPendingRecovery().catch(()=>({id:'storage',status:'failed',at:Date.now(),stopped:0,removed:0,error:'STORAGE'} as RecoveryResult));
  return startup;
}
export async function waitForRecovery():Promise<void>{
  if((await startup)?.status==='failed')throw Error('RECOVERY_REQUIRED');
}
