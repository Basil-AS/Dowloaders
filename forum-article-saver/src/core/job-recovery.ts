import {browser} from 'wxt/browser';
import {createDrainScheduler} from './drain-scheduler';
import {logDiagnostic} from './diagnostics';

/** Shared watchdog for active sequential collections. Discovery and normal
 * completion wake immediately. A periodic alarm is needed only while an
 * unpaused background-capable collection is active, including periods with
 * an empty queue so a missed discovery wake can still be recovered. */
export const JOB_RECOVERY_ALARM='commerce-job-recovery-v1';
type RecoveryState={active:boolean;paused:boolean;listingEnabled?:boolean};
export const needsJobRecovery=(state:RecoveryState|null|undefined)=>!!state?.active&&!state.paused&&state.listingEnabled!==false;
type Handler={check:()=>Promise<boolean>;known?:boolean;epoch:number};
const handlers=new Map<string,Handler>();
const report=()=>{void logDiagnostic({site:'Extension',stage:'queue-result',code:'STORAGE_ERROR'});};
let installed=false,legacyCleared=false,alarmSynchronized=false;
const wake=createDrainScheduler(async()=>{
  alarmSynchronized=false;
  const results=await Promise.allSettled([...handlers.values()].map(async handler=>{
    const epoch=handler.epoch;
    try{
      const active=await handler.check();
      if(handler.epoch===epoch)handler.known=active;
    }catch(error){
      if(handler.epoch===epoch)handler.known=undefined;
      throw error;
    }
  }));
  if(results.some(result=>result.status==='rejected'))report();
  // On a storage failure retain the recovery opportunity, not a false idle
  // state. Normal, confirmed idle does not have a recurring alarm.
  const active=[...handlers.values()].some(handler=>handler.known!==false);
  const existing=await browser.alarms.get(JOB_RECOVERY_ALARM);
  if(active&&!existing)await browser.alarms.create(JOB_RECOVERY_ALARM,{periodInMinutes:1});
  if(!active&&existing)await browser.alarms.clear(JOB_RECOVERY_ALARM);
  if(!legacyCleared){await browser.alarms.clear('wb-recording-wake');legacyCleared=true;}
  alarmSynchronized=true;
});
export function registerJobRecovery(key:string,check:()=>Promise<boolean>){
  if(handlers.has(key))throw Error('DUPLICATE_JOB_RECOVERY');
  handlers.set(key,{check,epoch:0});
  if(!installed){
    installed=true;
    browser.alarms.onAlarm.addListener(alarm=>{if(alarm.name===JOB_RECOVERY_ALARM)return wake().catch(report);});
    const startup=()=>wake().catch(report);
    browser.runtime.onStartup.addListener(startup);browser.runtime.onInstalled.addListener(startup);
  }
  void wake().catch(report);
}
/** Called after an authoritative durable commit and before acknowledgement.
 * Not dependent on a storage.local UI notification. Repeated row/lease
 * updates in the same activity state do not wake the watchdog. */
export async function notifyJobRecovery(key:string,state:RecoveryState|null){
  const handler=handlers.get(key);if(!handler)return;
  const active=needsJobRecovery(state);
  if(handler.known===active&&alarmSynchronized)return;
  handler.epoch++;handler.known=active;
  await wake().catch(report);
}
