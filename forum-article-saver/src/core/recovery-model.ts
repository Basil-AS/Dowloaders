import {marketplaces,type MarketId} from './marketplaces';
import type {Ban} from './gate';

export const RECOVERY_REQUEST='fasRecoveryRequest';
export const RECOVERY_RESULT='fasRecoveryResult';
export const RECOVERY_BANS='fasRecoveryBans';
export const RECOVERY_MARKETS=Object.keys(marketplaces) as MarketId[];
export type RecoveryAction='stop'|'clear'|'reset-local';
export type RecoveryScope=MarketId|'all';
export interface RecoveryRequest {
  version:1;id:string;action:RecoveryAction;scope:RecoveryScope;at:number;bans:Record<string,Ban>;
}
export interface RecoveryResult {
  id:string;status:'done'|'failed';stopped:number;removed:number;at:number;
  error?:'STORAGE'|'DATABASE'|'INVALID_REQUEST';
}
type RecordValue=Record<string,unknown>;
const record=(x:unknown):RecordValue|null=>x&&typeof x==='object'&&!Array.isArray(x)?x as RecordValue:null;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
export function recoveryBans(...sources:unknown[]):Record<string,Ban>{
  const bans=new Map<string,Ban>();
  for(const source of sources)for(const [host,value] of Object.entries(record(source)??{})){
    const b=record(value);if(!b||!finite(b.until)||!finite(b.status)||b.until<=Date.now()||!/^[-a-z0-9.]+(?::\d+)?$/i.test(host))continue;
    if((bans.get(host)?.until??0)<b.until)bans.set(host,{until:b.until,status:b.status});
  }
  return Object.fromEntries(bans);
}
export function parseRecoveryRequest(value:unknown):RecoveryRequest|null{
  const r=record(value);
  if(!r||r.version!==1||typeof r.id!=='string'||!/^[a-z0-9-]{1,80}$/i.test(r.id)||!finite(r.at))return null;
  if(r.action!=='stop'&&r.action!=='clear'&&r.action!=='reset-local')return null;
  if(r.scope!=='all'&&(typeof r.scope!=='string'||!Object.hasOwn(marketplaces,r.scope)))return null;
  if(r.action!=='clear'&&r.scope!=='all')return null;
  return {version:1,id:r.id,action:r.action,scope:r.scope as RecoveryScope,at:r.at,bans:recoveryBans(r.bans)};
}
export function recordingKeys(scope:RecoveryScope='all'):string[]{
  const markets=scope==='all'?RECOVERY_MARKETS:[scope];
  return markets.flatMap(m=>[m==='ozon'?'ozonSession':m==='ali'?'aliSession':m==='wb'?'wbSession':'uaeSession:'+m,'fastListing:'+m]);
}
/** Explicit allowlist, never storage.clear(): credentials, sync preferences,
 * unknown keys and marketplace cooldowns must survive destructive recovery. */
export function localDataKeys(keys:readonly string[]):string[]{
  const exact=new Set(['history','fasDiagnosticLog','customs:cbr-rate','fx:cbr-rates']);
  return keys.filter(k=>exact.has(k)||k.startsWith('priceWatch:'));
}
const nextGeneration=(x:unknown)=>finite(x)&&Number.isSafeInteger(x)&&x>=0&&x<Number.MAX_SAFE_INTEGER?x+1:1;
export function recoveryStopRecord(key:string,value:unknown,at:number):RecordValue|null{
  const s=record(value);if(!s||s.active!==true)return null;
  // Do not call provider-specific stop (which can join a stuck fetch).
  // Preserve every collected product and durable task, including failures.
  const next={...s,active:false,paused:false,stoppedAt:new Date(at).toISOString(),recoveryStopped:true};
  if(key==='ozonSession'){
    const stats=record(s.listingStats);
    return {...next,listingGeneration:nextGeneration(s.listingGeneration),
      listingStats:{attempted:0,added:0,failed:0,...stats,phase:'paused'}};
  }
  if(key.startsWith('fastListing:')||key.startsWith('uaeSession:'))
    return {...next,generation:nextGeneration(s.generation)};
  return next;
}
export function retainedAliCooldown(session:unknown,existing:unknown,at:number):number|null{
  const until=record(session)?.pausedUntil;
  return finite(until)&&until>at?Math.max(until,finite(existing)?existing:0):null;
}
