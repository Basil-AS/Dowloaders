/** Persist the claim on the existing durable task row. The session repository
 * commits the claim before a request and commits results and terminal task
 * state together. No second queue or cross-database commit is needed. */
export interface JobLease{owner:string;token:string;generation:number;expiresAt:number;attempts:number}
export interface LeasedJob{lease?:JobLease}
export interface PendingJob extends LeasedJob{state:'pending'|'done'|'failed'}
export interface JobRun{id:string;active:boolean;paused?:boolean;generation?:number}
export const jobGeneration=(run:{generation?:number})=>run.generation??0;
export const nextJobGeneration=(run:{generation?:number})=>jobGeneration(run)+1;
export const sameJobRun=<T extends JobRun>(current:T|null,previous:JobRun):current is T=>
  !!current&&current.active&&!current.paused&&current.id===previous.id&&jobGeneration(current)===jobGeneration(previous);
export function claimableLease(lease:JobLease|undefined,generation:number,now:number){
  return !lease||lease.generation!==generation||!Number.isFinite(lease.expiresAt)||lease.expiresAt<=now;
}
export function issueJobLease(previous:JobLease|undefined,generation:number,owner:string,now:number,ttl:number):JobLease{
  if(!claimableLease(previous,generation,now))throw Error('JOB_NOT_CLAIMABLE');
  if(!Number.isFinite(now)||!Number.isFinite(ttl)||ttl<=0||!owner)throw Error('INVALID_JOB_LEASE');
  return {owner,token:crypto.randomUUID(),generation,expiresAt:now+ttl,attempts:(previous?.attempts??0)+1};
}
export function sameJobLease(current:JobLease|undefined,claim:JobLease|undefined,generation:number){
  return !!current&&!!claim&&current.generation===generation&&claim.generation===generation&&current.owner===claim.owner&&current.token===claim.token;
}
export function ownsJobLease(current:JobLease|undefined,claim:JobLease|undefined,generation:number,now:number){
  return sameJobLease(current,claim,generation)&&current!.expiresAt>now;
}
export function claimablePending(task:PendingJob,generation:number,now:number){
  return task.state==='pending'&&claimableLease(task.lease,generation,now);
}
export function claimPending<T extends PendingJob>(task:T,generation:number,owner:string,now:number,ttl=180_000):T&{lease:JobLease}{
  if(!claimablePending(task,generation,now))throw Error('JOB_NOT_CLAIMABLE');
  return {...task,lease:issueJobLease(task.lease,generation,owner,now,ttl)};
}
export function ownsPending(current:PendingJob|undefined,claim:PendingJob,generation:number,now:number){
  return !!current&&current.state==='pending'&&ownsJobLease(current.lease,claim.lease,generation,now);
}
/** Release only the exact persisted claim, including after its deadline.
 * A newer owner must never be overwritten by a late finally block. */
export function releasePending<T extends PendingJob>(current:T,claim:PendingJob,generation:number):T{
  return current.state==='pending'&&sameJobLease(current.lease,claim.lease,generation)?{...current,lease:undefined}:current;
}
/** Arrays in session snapshots are immutable. Repeated permission checks and
 * late-result checks can reuse an index instead of scanning the entire queue.
 * Preserve first-match semantics for duplicate legacy rows. */
export function createTaskLookup<T>(key:(task:T)=>string){
  const indexes=new WeakMap<readonly T[],Map<string,T>>();
  return (tasks:readonly T[]|undefined,id:string):T|undefined=>{
    if(!tasks)return undefined;
    let index=indexes.get(tasks);
    if(!index){index=new Map();for(const task of tasks){const k=key(task);if(!index.has(k))index.set(k,task);}indexes.set(tasks,index);}
    return index.get(id);
  };
}
