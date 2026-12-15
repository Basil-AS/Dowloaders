// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
import {RecordingStore} from './recording-store';
import {createSerialExecutor} from './serial-executor';
const product=(id:string)=>({id,source:'product',price:100});
const fixture=(n=3)=>({id:'example',active:true,paused:false,products:Array.from({length:n},(_,i)=>product(String(n-i))),tasks:[{url:'https://example.test/1',state:'pending'}],sellers:[]});
describe('shared row storage',()=>{
  it('migrates all rows and order, retains the legacy source and survives reopening',async()=>{
    const source=fixture(),legacy=vi.fn(async()=>source),name=crypto.randomUUID();
    const store=new RecordingStore(legacy,name);
    expect(await store.read<typeof source>('wbSession')).toEqual(source);
    expect(await store.summary('wbSession')).toMatchObject({productCount:3,pending:1,revision:0});
    await store.close();
    const reopened=new RecordingStore(legacy,name);
    expect(await reopened.read('wbSession')).toEqual(source);
    expect(legacy).toHaveBeenCalledTimes(1);expect(source).toEqual(fixture());
    await reopened.close();
  });
  it('writes one changed product in a 10000-row collection, not a whole snapshot',async()=>{
    const source=fixture(10000),store=new RecordingStore(async()=>source,crypto.randomUUID());
    const value=(await store.read<typeof source>('wbSession'))!;
    const changed={...value,products:value.products.map((p,i)=>i===1?{...p,price:200}:p)};
    expect(await store.commit('wbSession',changed)).toMatchObject({writes:1,revision:1,summary:{productCount:10000}});
    expect(await store.read('wbSession')).toEqual(changed);
    expect(source.products[1]?.price).toBe(100);await store.close();
  },30000);
  it.each([100,1000,10000])('does not visit product rows for metadata or task-only writes (%i products)',async(n)=>{
    const source=fixture(n),store=new RecordingStore(async()=>source,crypto.randomUUID());
    const value=(await store.read<typeof source>('wbSession'))!;
    const paused={...value,paused:true};
    expect(await store.commit('wbSession',paused)).toMatchObject({writes:0,visitedRows:0,changedCollections:0,summary:{productCount:n,paused:true,pending:1}});
    const done={...paused,tasks:[{...paused.tasks[0]!,state:'done'}]};
    expect(await store.commit('wbSession',done)).toMatchObject({writes:1,visitedRows:2,changedCollections:1,summary:{productCount:n,pending:0}});
    expect(await store.read('wbSession')).toEqual(done);
    await store.close();
  },30000);
  it('preserves duplicate legacy identities and optional arrays across separate namespaces',async()=>{
    const source={...fixture(),products:[product('1'),{...product('1'),price:200}],tasks:undefined};
    const store=new RecordingStore(async key=>key==='aliSession'?source:{id:'fast',rows:[{key:'a',product:{title:'Example'}}]},crypto.randomUUID());
    expect(await store.read('aliSession')).toEqual(source);
    expect(await store.read('fastListing:ozon')).toEqual({id:'fast',rows:[{key:'a',product:{title:'Example'}}]});
    await store.commit('aliSession',null);
    expect(await store.read('aliSession')).toBeNull();
    expect(await store.summary('fastListing:ozon')).toMatchObject({rowCount:1});
    await store.close();
  });
  it('rejects a stale writer and keeps a deletion tombstone across restart',async()=>{
    const name=crypto.randomUUID(),source=fixture(),legacy=async()=>source;
    const a=new RecordingStore(legacy,name),b=new RecordingStore(legacy,name);
    await a.read('wbSession');await b.read('wbSession');
    await a.commit('wbSession',null);
    await expect(b.commit('wbSession',source)).rejects.toThrow('STALE');
    await a.close();await b.close();
    const reopened=new RecordingStore(legacy,name);
    expect(await reopened.read('wbSession')).toBeNull();await reopened.close();
  });
  it('does not publish an invalid migration and can retry the original source',async()=>{
    let source={id:'bad',products:'invalid'} as unknown as ReturnType<typeof fixture>;
    const store=new RecordingStore(async()=>source,crypto.randomUUID());
    await expect(store.read('wbSession')).rejects.toThrow('INVALID_COLLECTION');
    source=fixture();expect(await store.read('wbSession')).toEqual(source);await store.close();
  });
});
describe('shared mutation lane',()=>{
  it('serializes competing writes and recovers after rejection',async()=>{
    const run=createSerialExecutor(),order:number[]=[];
    const first=run(async()=>{order.push(1);throw Error('expected');});
    const second=run(async()=>{order.push(2);return 2;});
    await expect(first).rejects.toThrow('expected');await expect(second).resolves.toBe(2);expect(order).toEqual([1,2]);
  });
});
