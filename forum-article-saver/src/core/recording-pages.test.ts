// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
import {RecordingStore,summarizeRecording,RECORDING_DB_VERSION} from './recording-store';
const namespace='fastListing:ozon';
const row=(i:number)=>({key:String(100000+i),product:{name:'Example '+i,price:i}});
type Row=ReturnType<typeof row>;
const fixture=(n:number)=>({id:'s',active:true,paused:false,generation:1,scopeHash:'hash',sourceTabId:1,rows:Array.from({length:n},(_,i)=>row(i))});
type Fixture=ReturnType<typeof fixture>;
type Meta=Omit<Fixture,'rows'>;
const fence=async(store:RecordingStore)=>{const s=(await store.summary(namespace))!;return {id:s.id,generation:s.generation!,revision:s.revision};};
const limits={count:20000,bytes:100*1024*1024};
const readPages=async<T>(pages:AsyncIterable<readonly T[]>)=>{const out:T[]=[];for await(const page of pages)out.push(...page);return out;};

describe('bounded ordered recording reads',()=>{
  it.each([0,100,1000,10000])('reads %i rows in bounded pages without reconstructing the session',async(n)=>{
    const source=fixture(n),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      await store.summary(namespace); // complete import before measuring
      const getAll=vi.spyOn(IDBIndex.prototype,'getAll'),full=vi.spyOn(store,'read');
      try{
        const view=(await store.openCollection<Meta,Row>(namespace,'rows',source.id,128))!;
        expect(view.count).toBe(n);expect(view.meta).not.toHaveProperty('rows');
        let offset=0;
        for await(const page of view.pages()){
          expect(page.length).toBeLessThanOrEqual(128);
          expect(page).toEqual(source.rows.slice(offset,offset+page.length));offset+=page.length;
        }
        expect(offset).toBe(n);
        expect(full).not.toHaveBeenCalled();
        expect(getAll).toHaveBeenCalledTimes(Math.ceil(n/128));
        expect(getAll.mock.calls.every(([range,limit])=>range instanceof IDBKeyRange&&typeof limit==='number'&&limit<=129)).toBe(true);
      }finally{getAll.mockRestore();full.mockRestore();}
    }finally{await store.close();}
  },30000);
  it('rejects concurrent append, deletion and stale recording identity',async()=>{
    const source=fixture(4),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      await expect(store.openCollection(namespace,'rows','other')).rejects.toThrow('EXPORT_CHANGED');
      const view=(await store.openCollection<Meta,Row>(namespace,'rows','s',2))!,pages=view.pages();
      expect((await pages.next()).value).toEqual(source.rows.slice(0,2));
      await store.appendFast(namespace,await fence(store),[row(4)],limits);
      await expect(pages.next()).rejects.toThrow('EXPORT_CHANGED');
      const updated=(await store.openCollection<Meta,Row>(namespace,'rows'))!;
      expect(await readPages(updated.pages())).toEqual([...source.rows,row(4)]);
      const last=updated.pages();await last.next();
      await store.read(namespace);await store.commit(namespace,null);
      await expect(last.next()).rejects.toThrow('EXPORT_CHANGED');
      expect(await store.openCollection(namespace,'rows')).toBeNull();
    }finally{await store.close();}
  });
  it('patches controls without accessing product rows and fences a previous export',async()=>{
    const source=fixture(1000),store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const view=(await store.openCollection<Meta,Row>(namespace,'rows'))!;
      const expected=await fence(store),getAll=vi.spyOn(IDBIndex.prototype,'getAll'),get=vi.spyOn(IDBObjectStore.prototype,'get'),put=vi.spyOn(IDBObjectStore.prototype,'put');
      try{
        const paused=await store.patchFast(namespace,expected,{paused:true,generation:2});
        expect(paused.summary).toMatchObject({paused:true,generation:2,rowCount:1000,revision:expected.revision+1});
        expect(getAll).not.toHaveBeenCalled();expect(get).toHaveBeenCalledTimes(1);expect(put).toHaveBeenCalledTimes(1);
      }finally{getAll.mockRestore();get.mockRestore();put.mockRestore();}
      await expect(view.pages().next()).rejects.toThrow('EXPORT_CHANGED');
      await expect(store.patchFast(namespace,expected,{paused:false})).rejects.toThrow('STALE');
      await store.patchFast(namespace,await fence(store),{paused:false,generation:3});
      expect((await store.read<Fixture>(namespace))?.rows).toEqual(source.rows);
    }finally{await store.close();}
  });
  it('replaces and clears inactive collections by range without reading their rows',async()=>{
    const source={...fixture(1000),active:false},other={...fixture(2),id:'other'};
    const name=crypto.randomUUID(),legacy=async(key:string)=>key===namespace?source:other;
    const store=new RecordingStore(legacy,name);
    try{
      const expected=await fence(store);await store.summary('fastListing:wb');
      const getAll=vi.spyOn(IDBIndex.prototype,'getAll'),del=vi.spyOn(IDBObjectStore.prototype,'delete');
      try{
        await store.resetFast(namespace,expected,{...fixture(0),id:'replacement'});
        expect(getAll).not.toHaveBeenCalled();
        expect(del).toHaveBeenCalledTimes(1);expect(del.mock.calls[0]?.[0]).toBeInstanceOf(IDBKeyRange);
      }finally{getAll.mockRestore();del.mockRestore();}
      expect(await store.read<Fixture>(namespace)).toMatchObject({id:'replacement',rows:[]});
      expect(await store.read('fastListing:wb')).toEqual(other);
      await expect(store.resetFast(namespace,await fence(store),null)).rejects.toThrow('ACTIVE');
      await store.patchFast(namespace,await fence(store),{active:false,generation:2});
      await expect(store.resetFast(namespace,expected,null)).rejects.toThrow('STALE');
      await store.resetFast(namespace,await fence(store),null);
      expect(await store.read(namespace)).toBeNull();
      await store.close();
      const reopened=new RecordingStore(legacy,name);
      expect(await reopened.read(namespace)).toBeNull();expect(await reopened.read('fastListing:wb')).toEqual(other);
      await reopened.close();
    }finally{await store.close();}
  });
  it('rolls back range deletion if the header update fails',async()=>{
    const source={...fixture(5),active:false},store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const expected=await fence(store),put=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementationOnce(()=>{throw new DOMException('Full','QuotaExceededError');});
      try{await expect(store.resetFast(namespace,expected,null)).rejects.toMatchObject({name:'QuotaExceededError'});}
      finally{put.mockRestore();}
      expect(await store.summary(namespace)).toMatchObject({revision:expected.revision,rowCount:5});
      expect(await store.read(namespace)).toEqual(source);
    }finally{await store.close();}
  });
  it('upgrades the prior physical V1 database in place without reimporting, losing duplicate keys or reordering',async()=>{
    const name=crypto.randomUUID(),source={...fixture(3),rows:[row(4),row(1),{...row(4),product:{name:'Different observation',price:99}}]};
    const {rows,...meta}=source;
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const r=indexedDB.open(name,1);
      r.onupgradeneeded=()=>{
        r.result.createObjectStore('headers');
        const records=r.result.createObjectStore('rows',{keyPath:['namespace','collection','key']});
        records.createIndex('namespace','namespace');
      };
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    try{
      await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction(['headers','rows'],'readwrite'),seen=new Map<string,number>();
        tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
        tx.objectStore('headers').put({version:1,revision:7,meta,collections:['rows'],counts:{rows:rows.length},summary:summarizeRecording(source,7)},namespace);
        rows.forEach((value,order)=>{const occurrence=seen.get(value.key)??0;seen.set(value.key,occurrence+1);tx.objectStore('rows').add({namespace,collection:'rows',key:JSON.stringify([value.key,occurrence]),order,value});});
      });
    }finally{db.close();}
    const legacy=vi.fn(async()=>null),store=new RecordingStore(legacy,name);
    try{
      const view=(await store.openCollection<Meta,Row>(namespace,'rows','s',1))!;
      expect(view.revision).toBe(7);expect(await readPages(view.pages())).toEqual(rows);
      expect(legacy).not.toHaveBeenCalled();
      expect(await store.read(namespace)).toEqual(source);
      const databases=await indexedDB.databases();
      expect(databases.find(v=>v.name===name)?.version).toBe(RECORDING_DB_VERSION);
    }finally{await store.close();}
  });
});

describe('shared multi-collection revision view',()=>{
  const key='aliSession';
  const source={id:'full',active:false,paused:false,products:[{id:'p1',source:'listing'},{id:'p2',source:'product'}],sellers:[{id:'seller',name:'Example'}]};
  type FullMeta=Omit<typeof source,'products'|'sellers'>;
  it('uses one authoritative header and handles only explicitly optional missing arrays',async()=>{
    const store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      await store.summary(key);
      const get=vi.spyOn(IDBObjectStore.prototype,'get'),getAll=vi.spyOn(IDBIndex.prototype,'getAll');
      try{
        const view=(await store.openCollections<FullMeta>(key,[{name:'products'},{name:'sellers'},{name:'tasks',optional:true}],source.id,1))!;
        expect(get).toHaveBeenCalledTimes(1);expect(getAll).not.toHaveBeenCalled();
        expect(view.meta).not.toHaveProperty('products');expect(view.meta).not.toHaveProperty('sellers');
        const products=view.collection<(typeof source.products)[number]>('products'),sellers=view.collection<(typeof source.sellers)[number]>('sellers'),tasks=view.collection('tasks');
        expect(products.revision).toBe(view.revision);expect(sellers.revision).toBe(view.revision);expect(tasks.count).toBe(0);
        expect(await readPages(products.pages())).toEqual(source.products);
        expect(await readPages(sellers.pages())).toEqual(source.sellers);
        expect(await readPages(tasks.pages())).toEqual([]);
        expect(()=>view.collection('rows')).toThrow('INVALID_COLLECTION');
      }finally{get.mockRestore();getAll.mockRestore();}
      await expect(store.openCollections(key,[{name:'tasks'}],source.id)).rejects.toThrow('INVALID_COLLECTION');
      await expect(store.openCollections(key,[{name:'products'},{name:'products'}],source.id)).rejects.toThrow('INVALID_COLLECTION');
      await expect(store.openCollections(key,[{name:'unknown',optional:true}],source.id)).rejects.toThrow('INVALID_COLLECTION');
      await expect(store.openCollections(key,[{name:'products'}],'replacement')).rejects.toThrow('EXPORT_CHANGED');
    }finally{await store.close();}
  });
  it('cannot combine a completed seller read with products or absent tasks from a newer revision',async()=>{
    const store=new RecordingStore(async()=>source,crypto.randomUUID());
    try{
      const view=(await store.openCollections<FullMeta>(key,[{name:'products'},{name:'sellers'},{name:'tasks',optional:true}],source.id))!;
      expect(await readPages(view.collection('sellers').pages())).toEqual(source.sellers);
      const current=(await store.read<typeof source>(key))!;
      const changed:typeof source={...current,products:[...current.products,{id:'p3',source:'product'}]};
      await store.commit(key,changed);
      await expect(readPages(view.collection('products').pages())).rejects.toThrow('EXPORT_CHANGED');
      await expect(readPages(view.collection('tasks').pages())).rejects.toThrow('EXPORT_CHANGED');
      const updated=(await store.openCollections<FullMeta>(key,[{name:'products'},{name:'tasks',optional:true}],source.id))!;
      expect(updated.revision).toBe(view.revision+1);
      expect(updated.collection('products').count).toBe(3);
      expect(updated.collection('tasks').count).toBe(0);
    }finally{await store.close();}
  });
});
