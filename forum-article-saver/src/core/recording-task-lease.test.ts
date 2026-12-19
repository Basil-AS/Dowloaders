// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
import {RecordingStore} from './recording-store';
import {claimPending,type PendingJob} from './job-engine';

const namespace='wbSession';
type Task=PendingJob&{url:string;title:string};
const task=(i:number):Task=>({url:'https://example.test/product/'+i,title:'Fixture '+i,state:'pending'});
const fixture=(n:number)=>({id:'example',active:true,paused:false,generation:0,nextRequestAt:0,products:[{id:'p',source:'product'}],sellers:[],tasks:Array.from({length:n},(_,i)=>task(i))});
type Fixture=ReturnType<typeof fixture>;
describe('addressed task lease persistence',()=>{
  it.each([100,1000,10000])('changes one row in a queue of %i while retaining immutable snapshots',async(n)=>{
    const source=fixture(n),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const before=(await store.read<Fixture>(namespace))!,item=before.tasks.at(-1)!;
      const claim=claimPending(item,0,'worker',100,500);
      const reads=vi.spyOn(IDBObjectStore.prototype,'get'),writes=vi.spyOn(IDBObjectStore.prototype,'put'),all=vi.spyOn(IDBIndex.prototype,'getAll');
      try{
        expect(await store.patchTaskLease(namespace,before,item,claim.lease,500)).toMatchObject({revision:1,writes:1,visitedRows:1});
        expect(reads).toHaveBeenCalledTimes(2);expect(writes).toHaveBeenCalledTimes(2);expect(all).not.toHaveBeenCalled();
      }finally{reads.mockRestore();writes.mockRestore();all.mockRestore();}
      const after=(await store.read<Fixture>(namespace))!;
      expect(after.products).toBe(before.products);expect(after.tasks[0]).toBe(before.tasks[0]);
      expect(after.tasks.at(-1)).toEqual(claim);expect(before.tasks.at(-1)?.lease).toBeUndefined();expect(after.nextRequestAt).toBe(500);
      expect(await store.summary(namespace)).toMatchObject({pending:n,revision:1});
      await expect(store.patchTaskLease(namespace,before,item,undefined)).rejects.toThrow('STALE');
      await store.patchTaskLease(namespace,after,after.tasks.at(-1)!,undefined);
      const final=(await store.read<Fixture>(namespace))!;
      expect(final.tasks.at(-1)?.lease).toBeUndefined();expect(final.nextRequestAt).toBe(500);
      // A regular terminal update must see the addressed change in the cache.
      const completed:Fixture={...final,tasks:final.tasks.map(t=>t===final.tasks.at(-1)?{...t,state:'done'}:t)};
      await store.commit(namespace,completed);
      expect(await store.summary(namespace)).toMatchObject({pending:n-1,revision:3});
    }finally{await store.close();}
  },30000);
  it('updates the chosen duplicate identity without changing the earlier observation',async()=>{
    const source={...fixture(2),tasks:[task(1),{...task(1),title:'Second'}]};
    const store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const before=(await store.read<Fixture>(namespace))!,item=before.tasks[1]!,claim=claimPending(item,0,'worker',100,500);
      await store.patchTaskLease(namespace,before,item,claim.lease);
      expect((await store.read<Fixture>(namespace))?.tasks).toEqual([source.tasks[0],claim]);
    }finally{await store.close();}
  });
  it('rejects concurrent revision changes and rolls back a failed header write',async()=>{
    const source=fixture(2),name=crypto.randomUUID(),legacy=async()=>source;
    const a=new RecordingStore(legacy,name),b=new RecordingStore(legacy,name);
    try{
      const old=(await a.read<Fixture>(namespace))!,other=(await b.read<Fixture>(namespace))!;
      const item=old.tasks[0]!,claim=claimPending(item,0,'worker',100,500);
      const paused:Fixture={...other,paused:true};
      await b.commit(namespace,paused);
      await expect(a.patchTaskLease(namespace,old,item,claim.lease)).rejects.toThrow('STALE');
      const fresh=(await a.read<Fixture>(namespace))!;
      const original=IDBObjectStore.prototype.put;
      const fail=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,...args:Parameters<IDBObjectStore['put']>){
        if(this.name==='headers')throw new DOMException('Full','QuotaExceededError');
        return original.apply(this,args);
      });
      try{await expect(a.patchTaskLease(namespace,fresh,fresh.tasks[0]!,claim.lease)).rejects.toMatchObject({name:'QuotaExceededError'});}
      finally{fail.mockRestore();}
      expect(await a.read(namespace)).toEqual({...source,paused:true});
      expect(await a.summary(namespace)).toMatchObject({revision:1,pending:2});
    }finally{await a.close();await b.close();}
  });
});
