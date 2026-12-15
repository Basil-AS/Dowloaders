import {browser} from 'wxt/browser';
import {createDrainScheduler} from './drain-scheduler';
import {logDiagnostic} from './diagnostics';

/** One recovery clock for sequential commerce queues. Normal discovery wakes
 * immediately; this alarm recovers missed wakes and expired persisted leases
 * after worker suspension, without busy polling or bypassing provider pacing. */
export const JOB_RECOVERY_ALARM='commerce-job-recovery-v1';
const handlers=new Set<()=>void|Promise<void>>();
const report=()=>{void logDiagnostic({site:'Extension',stage:'queue-result',code:'STORAGE_ERROR'});};
const wake=createDrainScheduler(async()=>{
  const results=await Promise.allSettled([...handlers].map(handler=>Promise.resolve().then(handler)));
  if(results.some(result=>result.status==='rejected'))report();
});
let installed=false,ensuring:Promise<void>|undefined;
function ensure(){
  if(!ensuring)ensuring=(async()=>{
    if(!await browser.alarms.get(JOB_RECOVERY_ALARM))await browser.alarms.create(JOB_RECOVERY_ALARM,{periodInMinutes:1});
    await browser.alarms.clear('wb-recording-wake');
  })().finally(()=>{ensuring=undefined;});
  return ensuring;
}
export function registerJobRecovery(handler:()=>void|Promise<void>){
  handlers.add(handler);
  if(!installed){
    installed=true;
    browser.alarms.onAlarm.addListener(alarm=>{if(alarm.name===JOB_RECOVERY_ALARM)return wake().catch(report);});
    const startup=()=>ensure().then(()=>wake()).catch(report);
    browser.runtime.onStartup.addListener(startup);browser.runtime.onInstalled.addListener(startup);
    void ensure().catch(report);
  }
  void Promise.resolve().then(handler).catch(report);
}
