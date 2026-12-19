// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
import {PriceHistoryStore} from './price-history-store';
import {appendObservation,type PricePoint,type Watch} from './price-watch';
const point=(at:number,price=100):PricePoint=>({at,source:'page',price,currency:'RUB',original:null,dutyRub:null,dutyApproximate:false,customs:undefined,card:null,coupon:null,discount:null,offer:null,terms:[]});
const watch=(id='ozon:100001',points=[point(20),point(10),point(20,99)],next=30):Watch=>({id,url:'https://example.test/product/'+id,title:'Example '+id,market:'Ozon',points,next,checked:20,error:'',notify:false,instanceId:'example'});
describe('durable price history',()=>{
  it('migrates the exact legacy order and duplicate timestamps, retains the original and never reimports a removed item',async()=>{
    const source=watch(),other=watch('ozon:100002',[]),legacy=vi.fn(async()=>({items:[source,other],minutes:60})),name=crypto.randomUUID();
    const a=new PriceHistoryStore(legacy,name);
    expect(await a.get(source.id)).toEqual(source);
    expect(await a.get(other.id)).toEqual(other);
    expect(await a.minutes()).toBe(60);
    await a.remove(source.id);await a.close();
    const b=new PriceHistoryStore(legacy,name);
    expect(await b.get(source.id)).toBeUndefined();
    expect(await b.list()).toEqual([other]);
    expect(legacy).toHaveBeenCalledTimes(1);expect(source.points).toEqual(watch().points);
    await b.close();
  });
  it('does not open the observation store for scheduling or interval updates',async()=>{
    const items=Array.from({length:100},(_,i)=>watch('ozon:'+i,Array.from({length:180},(_,j)=>point(j)),i+1));
    const store=new PriceHistoryStore(async()=>({items,minutes:660}),crypto.randomUUID());
    await store.minutes();
    const tx=vi.spyOn(IDBDatabase.prototype,'transaction');
    try{
      const due=await store.dueMetadata(20,8,w=>Number(w.id.split(':')[1])%2===1);
      expect(due.map(w=>w.id)).toEqual(['ozon:1','ozon:3','ozon:5','ozon:7','ozon:9','ozon:11','ozon:13','ozon:15']);
      const meta=await store.getMetadata(items[0]!.id);
      expect(meta).not.toHaveProperty('points');
      await store.updateMetadata([{...meta!,next:100}],30);
      expect(await store.minutes()).toBe(30);
      expect(await store.listMetadata()).toHaveLength(100);
      expect(tx.mock.calls.every(([names])=>!(typeof names==='string'?[names]:Array.from(names)).includes('points'))).toBe(true);
    }finally{tx.mockRestore();}
    expect((await store.get(items[0]!.id))?.points).toEqual(items[0]!.points);
    await store.close();
  },30000);
  it('appends one point and evicts one old point without rewriting 179 retained observations',async()=>{
    const original=watch('ozon:1',Array.from({length:180},(_,i)=>point(i)));
    const store=new PriceHistoryStore(async()=>({items:[original],minutes:660}),crypto.randomUUID());
    const meta=(await store.getMetadata(original.id))!;
    const p=point(1000,90);
    expect(await store.append(meta,p)).toEqual({count:180,writes:1,removed:1});
    expect((await store.get(original.id))?.points).toEqual(appendObservation(original.points,p));
    expect(await store.append(meta,point(-100))).toEqual({count:180,writes:0,removed:0});
    expect((await store.get(original.id))?.points).toEqual(appendObservation(original.points,p));
    await store.close();
  });
  it('keeps schedule and observations atomic on storage failure and rejects removed/recreated identities',async()=>{
    const source=watch(),store=new PriceHistoryStore(async()=>({items:[source],minutes:660}),crypto.randomUUID());
    const meta=(await store.getMetadata(source.id))!;
    const fail=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementationOnce(()=>{throw new DOMException('Full','QuotaExceededError');});
    try{await expect(store.append({...meta,next:999},point(100))).rejects.toMatchObject({name:'QuotaExceededError'});}
    finally{fail.mockRestore();}
    expect(await store.get(source.id)).toEqual(source);
    await store.remove(source.id);await store.add({...source,instanceId:'replacement'});
    await expect(store.append(meta,point(100))).rejects.toThrow('NO_WATCH');
    expect((await store.get(source.id))?.points).toEqual(source.points);
    await store.close();
  });
  it('rolls back a failed import and an invalid batch of schedule changes',async()=>{
    const source=watch(),name=crypto.randomUUID();let items=[source,source];
    const store=new PriceHistoryStore(async()=>({items,minutes:660}),name);
    await expect(store.list()).rejects.toBeDefined();
    items=[source];
    expect(await store.list()).toEqual([source]);
    const meta=(await store.getMetadata(source.id))!;
    await expect(store.updateMetadata([{...meta,next:999},{...meta,id:'missing'}],30)).rejects.toThrow('NO_WATCH');
    expect(await store.minutes()).toBe(660);expect(await store.get(source.id)).toEqual(source);
    await store.close();
  });
});
