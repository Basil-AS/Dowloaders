// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
import {RecordingStore} from './recording-store';
import {claimPending,claimablePending,ownsPending,releasePending,sameJobRun,createTaskLookup,type PendingJob} from './job-engine';
type Task=PendingJob&{url:string};
const task=(url='https://example.test/1'):Task=>({url,state:'pending'});
describe('common durable job claims',()=>{
  it('fences old workers and old generations, with bounded recovery at expiry',()=>{
    const first=claimPending(task(),0,'a',100,20);
    expect(claimablePending(first,0,119)).toBe(false);
    expect(()=>claimPending(first,0,'b',119,20)).toThrow('JOB_NOT_CLAIMABLE');
    expect(ownsPending(first,first,0,119)).toBe(true);
    expect(ownsPending(first,first,0,120)).toBe(false);
    const second=claimPending(first,0,'b',120,20);
    expect(second.lease.attempts).toBe(2);
    expect(ownsPending(second,first,0,121)).toBe(false);
    expect(releasePending(second,first,0)).toBe(second);
    expect(releasePending(second,second,0).lease).toBeUndefined();
    const third=claimPending(second,1,'b',121,20);
    expect(ownsPending(third,second,1,122)).toBe(false);
    expect(claimablePending({...third,state:'done'},1,999)).toBe(false);
  });
  it('rejects stopped, paused, replaced and resumed runs',()=>{
    const run={id:'a',active:true,generation:1};
    expect(sameJobRun(run,run)).toBe(true);
    for(const changed of [{...run,active:false},{...run,paused:true},{...run,id:'b'},{...run,generation:2}])expect(sameJobRun(changed,run)).toBe(false);
    expect(sameJobRun({id:'a',active:true},{id:'a',active:true,generation:0})).toBe(true);
  });
  it('indexes a large immutable task list only once, and invalidates on replacement',()=>{
    const tasks=Array.from({length:10000},(_,i)=>task('https://example.test/'+i));
    const key=vi.fn((t:Task)=>t.url),lookup=createTaskLookup(key);
    for(let i=0;i<1000;i++)expect(lookup(tasks,tasks[9999]!.url)).toBe(tasks[9999]);
    expect(key).toHaveBeenCalledTimes(10000);
    const changed=[{...tasks[0]!,state:'done' as const},...tasks.slice(1)];
    expect(lookup(changed,tasks[0]!.url)?.state).toBe('done');
    expect(lookup([tasks[0]!,{...tasks[0]!,state:'failed'}],tasks[0]!.url)).toBe(tasks[0]);
  });
  it('persists claim before transport, recovers after reopen and prevents a stale commit',async()=>{
    const source={id:'fixture',active:true,paused:false,generation:0,tasks:[task()],products:[]};
    const name=crypto.randomUUID(),legacy=async()=>source;
    const a=new RecordingStore(legacy,name);
    const initial=(await a.read<typeof source>('wbSession'))!;
    const first=claimPending(initial.tasks[0]!,0,'first',10,20);
    const claimed={...initial,tasks:[first]};await a.commit('wbSession',claimed);
    await a.close();
    const b=new RecordingStore(legacy,name),c=new RecordingStore(legacy,name);
    const restored=(await b.read<typeof source>('wbSession'))!;
    expect(restored.tasks[0]).toEqual(first);
    expect(claimablePending(restored.tasks[0]!,0,29)).toBe(false);
    const old=(await c.read<typeof source>('wbSession'))!;
    const second=claimPending(restored.tasks[0]!,0,'second',30,20);
    const reclaimed={...restored,tasks:[second]};await b.commit('wbSession',reclaimed);
    const stale={...old,tasks:[{...old.tasks[0]!,state:'done' as const}]};
    await expect(c.commit('wbSession',stale)).rejects.toThrow('STALE');
    expect(ownsPending(second,first,0,31)).toBe(false);
    const completed={...reclaimed,tasks:[{...second,state:'done' as const,lease:undefined}]};await b.commit('wbSession',completed);
    expect((await b.read<typeof source>('wbSession'))?.tasks[0]?.state).toBe('done');
    await b.close();await c.close();
  });
});
