import {browser} from 'wxt/browser';
import {RecordingStore,type RecordingValue,type RecordingCollectionRequest,type FastAppendFence,type FastAppendLimits,type FastMetadataPatch} from './recording-store';
import {recordingSignal} from './recording-signal';
import type {JobLease,PendingJob} from './job-engine';
import {notifyJobRecovery} from './job-recovery';
import {waitForRecovery} from './recovery-runtime';

const store=new RecordingStore(async key=>{
  const value=(await browser.storage.local.get(key))[key];
  if(value==null)return null;
  if(typeof value!=='object'||Array.isArray(value)||typeof (value as RecordingValue).id!=='string')throw Error('RECORDING_STORAGE_INVALID_LEGACY');
  return value as RecordingValue;
});
export const readRecording=async<T extends RecordingValue>(key:string)=>{await waitForRecovery();return store.read<T>(key);};
export const readRecordingSummary=async(key:string)=>{await waitForRecovery();return store.summary(key);};
export const openRecordingCollection=async<M extends RecordingValue,R>(key:string,collection:string,id?:string)=>{await waitForRecovery();return store.openCollection<M,R>(key,collection,id);};
export const openRecordingCollections=async<M extends RecordingValue>(key:string,collections:readonly RecordingCollectionRequest[],id?:string)=>{await waitForRecovery();return store.openCollections<M>(key,collections,id);};
/** Only compact notifications leave IndexedDB. A failed notification cannot
 * roll back a successful durable commit; a fresh read always uses IndexedDB. */
export async function writeRecording(key:string,value:RecordingValue|null,notify=true):Promise<void>{
  await waitForRecovery();
  const saved=await store.commit(key,value);
  await notifyJobRecovery(key,saved.summary);
  if(notify||value===null)await browser.storage.local.set({[recordingSignal(key)]:saved.summary??{revision:saved.revision,active:false}}).catch(()=>{});
  // An explicit clear is different from automatic migration: it must also
  // remove the retained legacy snapshot. The tombstone remains authoritative.
  if(value===null)await browser.storage.local.remove(key);
}

export async function appendFastRecordingRows(key:string,expected:FastAppendFence,rows:readonly {key:string}[],limits:FastAppendLimits){
  await waitForRecovery();
  const saved=await store.appendFast(key,expected,rows,limits);
  if(saved.changed)await browser.storage.local.set({[recordingSignal(key)]:saved.summary??{revision:saved.revision,active:false}}).catch(()=>{});
  return {accepted:saved.accepted,limit:saved.limit};
}

export async function patchFastRecording(key:string,expected:FastAppendFence,patch:FastMetadataPatch){
  await waitForRecovery();
  const saved=await store.patchFast(key,expected,patch);
  await browser.storage.local.set({[recordingSignal(key)]:saved.summary}).catch(()=>{});
  return saved.summary;
}

export async function resetFastRecording(key:string,expected:FastAppendFence|null,value:RecordingValue|null){
  await waitForRecovery();
  const saved=await store.resetFast(key,expected,value);
  await browser.storage.local.set({[recordingSignal(key)]:saved.summary??{revision:saved.revision,active:false}}).catch(()=>{});
  if(value===null)await browser.storage.local.remove(key);
  return saved.summary;
}

/** Internal lease transition: no UI notification, counts are unchanged. */
export const patchRecordingTaskLease=async<T extends PendingJob>(key:string,session:RecordingValue,task:T,lease:JobLease|undefined,nextRequestAt?:number)=>{await waitForRecovery();return store.patchTaskLease(key,session,task,lease,nextRequestAt);};
