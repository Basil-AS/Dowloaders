import {browser} from 'wxt/browser';
import {recordingSignal} from '../core/recording-signal';

/** Notifications invalidate snapshots; discard stale asynchronous reads
 * and coalesce bursts of row updates. */
export function subscribeRecording<T>(key:string,read:()=>Promise<T>,apply:(value:T)=>void,onError:()=>void=()=>{}){
  let active=true,revision=0,timer:ReturnType<typeof setTimeout>|undefined;
  const load=()=>{const current=++revision;void read().then(value=>{if(active&&current===revision)apply(value);},()=>{if(active&&current===revision)onError();});};
  const wake=()=>{revision++;clearTimeout(timer);timer=setTimeout(load,60);};
  const changed=(changes:Record<string,unknown>,area:string)=>{if(area==='local'&&(Object.hasOwn(changes,recordingSignal(key))||Object.hasOwn(changes,key)))wake();};
  const visibility=()=>{if(document.visibilityState==='visible')wake();};
  browser.storage.onChanged.addListener(changed);
  document.addEventListener('visibilitychange',visibility);
  load();
  return ()=>{active=false;clearTimeout(timer);browser.storage.onChanged.removeListener(changed);document.removeEventListener('visibilitychange',visibility);};
}
