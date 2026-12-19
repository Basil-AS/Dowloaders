// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
import {RecordingStore} from './recording-store';
const namespace='fastListing:ozon';
const row=(i:number)=>({key:String(i),product:{name:'Пример '+i,price:i}});
const fixture=(n:number)=>({id:'s',active:true,paused:false,generation:1,scopeHash:'hash',sourceTabId:1,rows:Array.from({length:n},(_,i)=>row(i))});
const limits={count:20000,bytes:100*1024*1024};
const fence=async(store:RecordingStore)=>{const s=(await store.summary(namespace))!;return {id:s.id,generation:s.generation!,revision:s.revision};};
describe('addressed listing admission',()=>{
  it.each([100,1000,10000])('uses two keyed reads and one new write in a %i-row recording',async(n)=>{
    const initial=fixture(n),store=new RecordingStore(async()=>initial,crypto.randomUUID());
    try{
      const expected=await fence(store);
      const fullReads=vi.spyOn(IDBIndex.prototype,'getAll'),payloadReads=vi.spyOn(IDBObjectStore.prototype,'get'),keyReads=vi.spyOn(IDBObjectStore.prototype,'getKey');
      try{
        const result=await store.appendFast(namespace,expected,[{...row(0),product:{name:'changed',price:999}},row(n),row(n)],limits);
        expect(result).toMatchObject({accepted:['0',String(n),String(n)],writes:1,pointReads:2,limit:false,changed:true,summary:{rowCount:n+1,scopeHash:'hash'}});
        expect(fullReads).not.toHaveBeenCalled();
        expect(payloadReads).toHaveBeenCalledTimes(1); // header only
        expect(keyReads).toHaveBeenCalledTimes(2);
      }finally{fullReads.mockRestore();payloadReads.mockRestore();keyReads.mockRestore();}
      const saved=(await store.read<typeof initial>(namespace))!;
      expect(saved.rows[0]).toEqual(initial.rows[0]);
      expect(saved.rows.at(-1)).toEqual(row(n));
      expect(saved.rows.length).toBe(n+1);
    }finally{await store.close();}
  },30000);
  it('checks one key per identity in a batch and preserves acknowledgement order',async()=>{
    const source=fixture(2),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const result=await store.appendFast(namespace,await fence(store),[row(1),row(2),row(1),row(3),row(2),row(3)],{count:3,bytes:100000});
      expect(result).toMatchObject({accepted:['1','2','1','2'],pointReads:3,writes:1,limit:true,summary:{rowCount:3,paused:true}});
      expect((await store.read<typeof source>(namespace))?.rows).toEqual([...source.rows,row(2)]);
    }finally{await store.close();}
  });
  it('rejects stale generations and revisions and preserves first observations',async()=>{
    const store=new RecordingStore(async()=>fixture(1),crypto.randomUUID());
    try{
      const expected=await fence(store);
      expect(await store.appendFast(namespace,{...expected,generation:0},[row(1)],limits)).toMatchObject({accepted:[],changed:false});
      expect(await store.appendFast(namespace,expected,[row(1)],limits)).toMatchObject({writes:1});
      expect(await store.appendFast(namespace,expected,[row(2)],limits)).toMatchObject({accepted:[],changed:false});
      expect(await store.appendFast(namespace,await fence(store),[row(0)],limits)).toMatchObject({accepted:['0'],writes:0,changed:false});
    }finally{await store.close();}
  });
  it('keeps the byte budget atomic and retains Unicode rows after the count cap',async()=>{
    const source=fixture(1),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const result=await store.appendFast(namespace,await fence(store),[row(1),row(2)],{count:2,bytes:100000});
      expect(result).toMatchObject({accepted:['1'],limit:true,writes:1,summary:{paused:true,rowCount:2,generation:2,lastError:'LISTING_ITEM_LIMIT'}});
      const saved=(await store.read<typeof source>(namespace))!;
      expect(saved.rows).toEqual([row(0),row(1)]);
      const active={...saved,paused:false};
      await store.commit(namespace,active);
      const exact=new TextEncoder().encode(JSON.stringify({...active,rows:[...active.rows,row(2)]})).length;
      const overflow=await store.appendFast(namespace,await fence(store),[row(2)],{count:100,bytes:exact-1});
      expect(overflow).toMatchObject({accepted:[],limit:true,writes:0,summary:{rowCount:2,lastError:'LISTING_STORAGE_LIMIT'}});
      expect((await store.read<typeof source>(namespace))?.rows).toEqual(saved.rows);
    }finally{await store.close();}
  });
  it('aborts row and header together on quota failure',async()=>{
    const source=fixture(1),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const expected=await fence(store),spy=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementationOnce(()=>{throw new DOMException('Full','QuotaExceededError');});
      try{await expect(store.appendFast(namespace,expected,[row(1)],limits)).rejects.toMatchObject({name:'QuotaExceededError'});}
      finally{spy.mockRestore();}
      expect(await store.summary(namespace)).toMatchObject({revision:expected.revision,rowCount:1});
      expect(await store.read(namespace)).toEqual(source);
    }finally{await store.close();}
  });
});
