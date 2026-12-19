// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
import {OzonStore} from './ozon-store';
import {claimOzonJob,claimable,ownsOzonClaim,leaseTime,type OzonListingJob} from './ozon-queue-model';
import type {OzonSession} from './ozon-session';
import type {OzonProduct} from './ozon';

const product=(sku:string):OzonProduct=>({
  sku,title:'Product '+sku,url:'https://ozon.ru/product/item-'+sku+'/',
  capturedAt:'2026-01-01',currency:'RUB',cardPrice:100,cardPriceLabel:'Card',price:120,
  originalPrice:null,available:true,rating:5,reviewCount:2,brand:null,
  description:null,composition:null,characteristics:[],seller:null,
});
const job:OzonListingJob={sessionId:'a',sku:'701',url:product('701').url,listingUrl:'https://ozon.ru/category/items-1/',listingType:'category',position:1,tabId:1};
const fixture=(n=1):OzonSession=>({
  id:'a',active:true,startedAt:'2026-01-01',stoppedAt:null,lastError:null,listingEnabled:true,
  products:Array.from({length:n},(_,i)=>product(String(n-i))),listingQueue:[job],
});

describe('Ozon durable storage',()=>{
  it('resumes an interrupted migration without losing row order or updating the legacy source',async()=>{
    const source=fixture(1000),legacy=vi.fn(async()=>source),name=crypto.randomUUID();
    const first=new OzonStore(legacy,name,()=>{throw Error('interrupted');});
    await expect(first.read()).rejects.toThrow('interrupted');
    await first.close();
    const checkpoints:number[]=[];
    const second=new OzonStore(legacy,name,n=>checkpoints.push(n));
    expect(await second.read()).toEqual(source);
    expect(checkpoints).toEqual([512,768]);
    expect(await second.product('17')).toEqual(product('17'));
    expect(await second.summary()).toMatchObject({productCount:1000,revision:0});
    await second.close();
    const reopened=new OzonStore(legacy,name);
    expect(await reopened.read()).toEqual(fixture(1000));
    expect(legacy).toHaveBeenCalledTimes(2);
    expect(source).toEqual(fixture(1000));
    await reopened.close();
  });
  it('rejects duplicate keys without exposing partial data and retries a corrected import',async()=>{
    const source=fixture(300);
    source.products.push(product('1'));
    const db=new OzonStore(async()=>source,crypto.randomUUID());
    await expect(db.read()).rejects.toThrow();
    source.products.pop();
    expect(await db.read()).toEqual(source);
    await db.close();
  });
  it('fences duplicate claims, recovers expired work, and commits the product with the dequeue',async()=>{
    const name=crypto.randomUUID(),source=fixture(),legacy=async()=>source;
    const a=new OzonStore(legacy,name),b=new OzonStore(legacy,name);
    const previous=(await a.read())!,stale=(await b.read())!;
    const first=claimOzonJob(job,0,'a',100);
    const running={...previous,listingQueue:[first]};
    await a.commit(previous,running);
    await expect(b.commit(stale,{...stale,listingQueue:[]})).rejects.toThrow('STALE');
    const recovered=(await b.read())!;
    const current=recovered.listingQueue![0]!;
    expect(claimable(current,0,101)).toBe(false);
    expect(ownsOzonClaim(current,first,1,101)).toBe(false);
    const second=claimOzonJob(current,0,'b',100+leaseTime);
    expect(second.lease?.attempts).toBe(2);
    expect(ownsOzonClaim(second,first,0,101+leaseTime)).toBe(false);
    const reassigned={...recovered,listingQueue:[second]};
    await b.commit(recovered,reassigned);
    await expect(a.commit(running,{...running,listingQueue:[]})).rejects.toThrow('STALE');
    const completed={...reassigned,products:[...reassigned.products,product('701')],listingQueue:[]};
    expect((await b.commit(reassigned,completed)).writes).toBe(2);
    expect(await a.read()).toEqual(completed);
    await a.close();await b.close();
  });
  it('patches one persistent listing lease by SKU in a 10000-job queue',async()=>{
    const source=fixture(),name=crypto.randomUUID();
    source.listingQueue=Array.from({length:10000},(_,i)=>({...job,sku:String(10000+i),url:`https://ozon.ru/product/item-${10000+i}/`,position:i+1}));
    const db=new OzonStore(async()=>source,name),peer=new OzonStore(async()=>source,name),before=(await db.read())!,stale=(await peer.read())!;
    const target=before.listingQueue![9999]!,claimed=claimOzonJob(target,0,'worker',1000);
    const result=await db.patchListingLease(before,target,claimed.lease);
    expect(result).toMatchObject({writes:1,visitedRows:1});
    expect(result.session.listingQueue![9999]).toEqual(claimed);
    expect(await db.summary()).toMatchObject({revision:1,productCount:1});
    await expect(peer.patchListingLease(stale,stale.listingQueue![9999]!,claimed.lease)).rejects.toThrow('STALE');
    expect((await peer.read())?.listingQueue?.[9999]).toEqual(claimed);
    await peer.close();await db.close();
    const reopened=new OzonStore(async()=>source,name);
    await expect(reopened.read()).resolves.toMatchObject({listingQueue:[...source.listingQueue!.slice(0,9999),claimed]});
    await reopened.close();
  },30000);
  it('aborts on quota failure and preserves the previous result and queue',async()=>{
    const db=new OzonStore(async()=>fixture(),crypto.randomUUID());
    const previous=(await db.read())!;
    const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementationOnce(()=>{throw new DOMException('Full','QuotaExceededError');});
    try{
      await expect(db.commit(previous,{...previous,products:[product('2')],listingQueue:[]})).rejects.toMatchObject({name:'QuotaExceededError'});
    }finally{spy.mockRestore();}
    await db.close();
    expect(await db.read()).toEqual(fixture());
    await db.close();
  });
  it('updates one product only and never resurrects legacy rows after an explicit clear',async()=>{
    const db=new OzonStore(async()=>fixture(500),crypto.randomUUID());
    const s=(await db.read())!,next={...s,products:s.products.map(p=>p.sku==='2'?{...p,price:200}:p)};
    expect((await db.commit(s,next)).writes).toBe(1);
    expect((await db.product('2'))?.price).toBe(200);
    await db.commit(next,null);
    await db.close();
    expect(await db.read()).toBeNull();
    expect(await db.product('2')).toBeUndefined();
    await db.close();
  });
  it('reads collection snapshots through the durable order index without sorting object-store results',async()=>{
    const source=fixture(3),name=crypto.randomUUID(),first=new OzonStore(async()=>source,name);
    await first.read();await first.close();
    const reader=new OzonStore(async()=>{throw Error('existing database must not reimport');},name);
    const indexRead=vi.spyOn(IDBIndex.prototype,'getAll'),storeRead=vi.spyOn(IDBObjectStore.prototype,'getAll');
    try{
      expect((await reader.read())?.products?.map(p=>p.sku)).toEqual(source.products.map(p=>p.sku));
      expect(indexRead).toHaveBeenCalledTimes(2);
      expect(storeRead).not.toHaveBeenCalled();
    }finally{indexRead.mockRestore();storeRead.mockRestore();await reader.close();}
  });
});

it.each([100,1000,10000])('keeps single-product writes bounded at %i items',async n=>{
  const source=fixture(n),db=new OzonStore(async()=>source,crypto.randomUUID());
  const before=performance.now();
  const old=(await db.read())!;
  const migrated=performance.now();
  const next={...old,products:old.products.map((p,i)=>i===0?{...p,price:200}:p)};
  const result=await db.commit(old,next);
  const updated=performance.now();
  expect(result.writes).toBe(1);
  expect(result.summary?.productCount).toBe(n);
  await db.close();
  expect((await db.read())?.products).toEqual(next.products);
  await db.close();
  if(process.env.FAS_BENCH)console.log(JSON.stringify({n,legacyBytes:JSON.stringify(next).length,
    changedBytes:JSON.stringify(next.products[0]).length,signalBytes:JSON.stringify(result.summary).length,
    migrateAndReadMs:Math.round(migrated-before),updateMs:Math.round((updated-migrated)*10)/10}));
},30000);

// A synthetic version-1 database is independent of the legacy JSON path.
// Preserve original order, sparse sequence and optional-array presence.
async function installV1(name:string,source:OzonSession){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open(name,1);
    req.onupgradeneeded=()=>{for(const table of ['head','products','sellers','listingQueue','mobileCandidates'])req.result.createObjectStore(table);};
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
  try{
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(['head','products','sellers','listingQueue','mobileCandidates'],'readwrite');
      tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
      const {products,sellers,listingQueue,mobileCandidates,...meta}=source;
      const present=['products',...(sellers?['sellers']:[]),...(listingQueue?['listingQueue']:[]),...(mobileCandidates?['mobileCandidates']:[])];
      let sequence=3;
      for(const [table,rows] of [['products',products],['sellers',sellers??[]],['listingQueue',listingQueue??[]],['mobileCandidates',mobileCandidates??[]]] as const){
        rows.forEach((value,i)=>{
          tx.objectStore(table).put({value,order:sequence},'sku' in value?value.sku:String(i));
          sequence+=3;
        });
      }
      tx.objectStore('head').put({version:1,revision:7,meta,counts:{products:products.length,sellers:sellers?.length??0,listingQueue:listingQueue?.length??0,mobileCandidates:mobileCandidates?.length??0},sequence,present},'current');
    });
  }finally{db.close();}
}
async function collect<T>(pages:AsyncIterable<readonly T[]>){
  const rows:T[]=[];for await(const page of pages)rows.push(...page);return rows;
}

async function rawQueueHeader(name:string){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open(name,3);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  try{return await new Promise<Record<string,unknown>>((resolve,reject)=>{const tx=db.transaction('head','readonly'),req=tx.objectStore('head').get('current');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
  finally{db.close();}
}
async function mutateQueueControl(name:string,sku:string,mutate:(row:Record<string,unknown>)=>Record<string,unknown>){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open(name,3);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction('listingQueueControl','readwrite'),store=tx.objectStore('listingQueueControl'),get=store.get(sku);get.onsuccess=()=>{if(!get.result){tx.abort();return;}store.put(mutate(get.result));};tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);});}
  finally{db.close();}
}

describe('Ozon queue control v3 preparation (non-authoritative)',()=>{
  const queueOf=(n:number)=>Array.from({length:n},(_,i)=>({...job,sku:String(50000+i),url:`https://ozon.ru/product/item-${50000+i}/`,position:i+1}));
  it('seeds a 10000-row sidecar in bounded resumable batches without changing v2 payload',async()=>{
    const source=fixture(),name=crypto.randomUUID();source.listingQueue=queueOf(10000);
    const store=new OzonStore(async()=>source,name);try{
      const before=(await store.read())!;const getAll=vi.spyOn(IDBIndex.prototype,'getAll');
      try{
        const result=await store.prepareListingQueueControl({batchSize:128});
        expect(result).toMatchObject({mode:'v3',count:10000});expect(result.digest).toMatch(/^[a-f0-9]{64}$/);
        expect(getAll).toHaveBeenCalled();expect(getAll.mock.calls.every(([,limit])=>limit===128)).toBe(true);
        expect((await store.read())?.listingQueue).toEqual(before.listingQueue);
        expect(await rawQueueHeader(name)).toMatchObject({queueMode:'v3',queueControlRevision:0,queueControlCount:10000,queueControlDigest:result.digest});
      }finally{getAll.mockRestore();}
    }finally{await store.close();}
  },30000);

  it('resumes an interrupted copy from its checkpoint and is idempotent',async()=>{
    const source=fixture(),name=crypto.randomUUID();source.listingQueue=queueOf(700);
    const first=new OzonStore(async()=>source,name);await first.read();
    await expect(first.prepareListingQueueControl({batchSize:100,afterBatch:(_phase,offset)=>{if(offset===200)throw Error('interrupted');}})).rejects.toThrow('interrupted');
    expect(await first.read()).toEqual(source);await first.close();
    const offsets:number[]=[],second=new OzonStore(async()=>source,name);
    try{
      const done=await second.prepareListingQueueControl({batchSize:100,afterBatch:(phase,offset)=>{if(phase==='copy')offsets.push(offset);}});
      expect(done).toMatchObject({mode:'v3',count:700});expect(offsets[0]).toBe(300);expect(offsets.at(-1)).toBe(700);
      expect(await second.prepareListingQueueControl()).toEqual(done);
      expect((await second.read())?.listingQueue).toEqual(source.listingQueue);
    }finally{await second.close();}
  });

  it('refuses to flip the mode marker when a seeded lease/control row mismatches',async()=>{
    const source=fixture(),name=crypto.randomUUID();
    source.listingQueue=[{...job,lease:{generation:0,owner:'worker',token:'token',attempts:1,expiresAt:1000}}];
    const store=new OzonStore(async()=>source,name);try{
      await store.read();
      await expect(store.prepareListingQueueControl({batchSize:1,afterBatch:async(phase)=>{
        if(phase==='copy')await mutateQueueControl(name,job.sku,row=>({...row,generation:99}));
      }})).rejects.toThrow('QUEUE_MIGRATION_VERIFY');
      expect(await rawQueueHeader(name)).toMatchObject({queueMode:'v2',queueRevision:0});
      expect((await store.read())?.listingQueue).toEqual(source.listingQueue);
    }finally{await store.close();}
  });

  it('leaves the v2 queue readable after quota failure and retries safely',async()=>{
    const source=fixture(),name=crypto.randomUUID();source.listingQueue=queueOf(3);
    const store=new OzonStore(async()=>source,name);try{
      await store.read();
      const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementationOnce(()=>{throw new DOMException('Full','QuotaExceededError');});
      try{await expect(store.prepareListingQueueControl({batchSize:1})).rejects.toMatchObject({name:'QuotaExceededError'});}
      finally{spy.mockRestore();}
      expect((await store.read())?.listingQueue).toEqual(source.listingQueue);
      await expect(store.prepareListingQueueControl({batchSize:1})).resolves.toMatchObject({mode:'v3',count:3});
    }finally{await store.close();}
  });

  it('pins migration to queueRevision, tolerates product-only edits, and invalidates on queue edits',async()=>{
    const source=fixture(),name=crypto.randomUUID();source.listingQueue=queueOf(2);
    const store=new OzonStore(async()=>source,name);try{
      let session=(await store.read())!;await store.prepareListingQueueControl();
      session=(await store.read())!;
      await store.commit(session,{...session,products:[{...session.products[0]!,price:200},...session.products.slice(1)]});
      expect(await rawQueueHeader(name)).toMatchObject({queueMode:'v3',queueRevision:0,queueControlRevision:0});
      session=(await store.read())!;
      await store.commit(session,{...session,listingQueue:[...session.listingQueue!,{...job,sku:'additional',url:'https://ozon.ru/product/additional/'}]});
      expect(await rawQueueHeader(name)).toMatchObject({queueMode:'v2',queueRevision:1});
      await expect(store.prepareListingQueueControl()).resolves.toMatchObject({mode:'v3',count:3});
    }finally{await store.close();}
  });

  it('aborts on a concurrent authoritative queue mutation and can rebuild from v2',async()=>{
    const source=fixture(),name=crypto.randomUUID();source.listingQueue=queueOf(3);
    const a=new OzonStore(async()=>source,name),b=new OzonStore(async()=>source,name);
    try{
      await a.read();const before=(await b.read())!;let changed=false;
      await expect(a.prepareListingQueueControl({batchSize:1,afterBatch:async(phase)=>{
        if(phase==='copy'&&!changed){changed=true;await b.commit(before,{...before,listingQueue:before.listingQueue!.slice(1)});}
      }})).rejects.toThrow('QUEUE_SOURCE_CHANGED');
      expect(await rawQueueHeader(name)).toMatchObject({queueMode:'v2',queueRevision:1});
      expect((await b.read())?.listingQueue).toEqual(before.listingQueue!.slice(1));
      await expect(a.prepareListingQueueControl({batchSize:1})).resolves.toMatchObject({mode:'v3',count:2});
    }finally{await a.close();await b.close();}
  });
});

describe('Ozon ordered revision views',()=>{
  it('upgrades a populated version-1 database without reimport, rewriting order or dropping optional fields',async()=>{
    const source=fixture(259),name=crypto.randomUUID();
    await installV1(name,source);
    const legacy=vi.fn(async()=>{throw Error('must not reimport');});
    const store=new OzonStore(legacy,name);
    try{
      const view=(await store.openCollections(source.id))!;
      expect(view.revision).toBe(7);
      expect(view.meta).not.toHaveProperty('products');
      expect(await collect(view.collection<OzonProduct>('products').pages())).toEqual(source.products);
      expect(await collect(view.collection('listingQueue').pages())).toEqual(source.listingQueue);
      expect(await collect(view.collection('sellers').pages())).toEqual([]);
      expect(await store.read()).toEqual(source);
      expect(legacy).not.toHaveBeenCalled();
      expect(()=>view.collection('unknown')).toThrow('INVALID_COLLECTION');
      await expect(store.openCollections('replaced')).rejects.toThrow('EXPORT_CHANGED');
      await expect(store.openCollections(source.id,0)).rejects.toThrow('PAGE_SIZE');
    }finally{await store.close();}
  });
  it.each([100,1000,10000])('bounds ordered payload reads for %i products, without rebuilding a session',async(n)=>{
    const source=fixture(n),store=new OzonStore(async()=>source,crypto.randomUUID());
    try{
      await store.summary();
      const full=vi.spyOn(store,'read'),objectRead=vi.spyOn(IDBObjectStore.prototype,'getAll'),indexRead=vi.spyOn(IDBIndex.prototype,'getAll');
      try{
        const view=(await store.openCollections(source.id))!;
        expect(indexRead).not.toHaveBeenCalled();
        const seen:string[]=[];
        for await(const page of view.collection<OzonProduct>('products').pages()){
          expect(page.length).toBeLessThanOrEqual(128);seen.push(...page.map(p=>p.sku));
        }
        expect(seen).toEqual(source.products.map(p=>p.sku));
        expect(full).not.toHaveBeenCalled();expect(objectRead).not.toHaveBeenCalled();
        expect(indexRead).toHaveBeenCalledTimes(Math.ceil(n/128));
        expect(indexRead.mock.calls.every(([range,limit])=>range instanceof IDBKeyRange&&typeof limit==='number'&&limit<=129)).toBe(true);
      }finally{full.mockRestore();objectRead.mockRestore();indexRead.mockRestore();}
    }finally{await store.close();}
  },30000);
  it('preserves append order across deletion gaps and later inserts',async()=>{
    const source=fixture(259),store=new OzonStore(async()=>source,crypto.randomUUID());
    try{
      const previous=(await store.read())!;
      const changed:OzonSession={...previous,products:[...previous.products.filter((_,i)=>i%3!==0),product('new')]};
      await store.commit(previous,changed);
      const view=(await store.openCollections(source.id,7))!;
      expect(await collect(view.collection<OzonProduct>('products').pages())).toEqual(changed.products);
    }finally{await store.close();}
  });
  it('rejects concurrent edits, replacement and empty optional views after a revision changes',async()=>{
    const source=fixture(259),name=crypto.randomUUID(),a=new OzonStore(async()=>source,name),b=new OzonStore(async()=>source,name);
    try{
      const view=(await a.openCollections(source.id))!,pages=view.collection<OzonProduct>('products').pages();
      expect((await pages.next()).value).toHaveLength(128);
      const previous=(await b.read())!;
      const changed:OzonSession={...previous,paused:true};
      await b.commit(previous,changed);
      await expect(pages.next()).rejects.toThrow('EXPORT_CHANGED');
      await expect(collect(view.collection('sellers').pages())).rejects.toThrow('EXPORT_CHANGED');
      const next=(await a.openCollections(source.id))!;
      await b.commit(changed,null);
      await expect(collect(next.collection('products').pages())).rejects.toThrow('EXPORT_CHANGED');
      expect(await a.openCollections()).toBeNull();
    }finally{await a.close();await b.close();}
  });
});
