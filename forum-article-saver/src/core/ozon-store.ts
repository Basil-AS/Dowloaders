import type {OzonSession} from './ozon-session';
import type {RecordingReadView} from './recording-store';
import type {JobLease} from './job-engine';
import type {OzonListingJob} from './ozon-queue-model';

const collections=['products','sellers','listingQueue','mobileCandidates'] as const;
type Collection=typeof collections[number];
type Row=NonNullable<OzonSession[Collection]>[number];
export type OzonRecordingMeta=Omit<OzonSession,Collection>;
type Metadata=OzonRecordingMeta;
type Header={version:1;revision:number;meta:Metadata|null;counts:Record<Collection,number>;sequence:number;present:Collection[]};
type Stored={order:number;value:Row};
type Checkpoint={digest:string;offset:number};
type Snapshot={header:Header;session:OzonSession|null};
const stores=['head',...collections];
const migrationBatch=256;
const ORDER_INDEX='recordingOrder';
const PAGE_SIZE=128;
const failure=(code:string)=>new Error('OZON_STORAGE_'+code);

function request<T>(r:IDBRequest<T>):Promise<T>{
  return new Promise((resolve,reject)=>{
    r.onsuccess=()=>resolve(r.result);
    r.onerror=()=>reject(r.error??failure('REQUEST'));
  });
}

/** Only IDB requests and synchronous data transformations belong inside this callback. */
async function transaction<T>(db:IDBDatabase,names:string[],mode:IDBTransactionMode,run:(tx:IDBTransaction)=>Promise<T>){
  const tx=db.transaction(names,mode);
  const completed=new Promise<void>((resolve,reject)=>{
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error??failure('ABORT'));
  });
  // An individual request can reject before the enclosing abort event.
  try{
    const result=await run(tx);
    await completed;
    return result;
  }catch(error){
    try{tx.abort();}catch{/* Already terminated. */}
    await completed.catch(()=>{});
    throw error;
  }
}
function metadata(session:OzonSession|null):Metadata|null{
  if(!session)return null;
  const {products,sellers,listingQueue,mobileCandidates,...rest}=session;
  return rest;
}
function counts(s:OzonSession|null){
  return {products:s?.products.length??0,sellers:s?.sellers?.length??0,
    listingQueue:s?.listingQueue?.length??0,mobileCandidates:s?.mobileCandidates?.length??0};
}
function key(row:Row,index:number):string{
  // Sellers are append-only and their public URL can change during enrichment.
  if(!('sku' in row))return String(index);
  if(typeof row.sku!=='string'||!row.sku)throw failure('KEY');
  return row.sku;
}

export function ozonSummary(session:Metadata|null,count:number,revision:number,sellerCount=0){
  if(!session)return null;
  const {id,active,paused,listingEnabled,lastError,listingStats,listingGeneration}=session;
  return {id,active,paused,listingEnabled,lastError,listingStats,listingGeneration,productCount:count,sellerCount,revision};
}

/** One active recording. The row sets and their header are published in one transaction. */
export class OzonStore {
  private connection?:Promise<IDBDatabase>;
  private cache?:Snapshot;
  private preparing?:Promise<void>;
  constructor(private legacy:()=>Promise<OzonSession|null>,private name='fas-ozon-v4',
    private onBatch?:(offset:number)=>void){}

  private open(){
    if(!this.connection)this.connection=new Promise<IDBDatabase>((resolve,reject)=>{
      const r=indexedDB.open(this.name,2);
      r.onupgradeneeded=()=>{
        // Version 1 already stores the durable order on every row. Index
        // existing rows in the upgrade transaction; never clear/reimport.
        if(!r.result.objectStoreNames.contains('head'))r.result.createObjectStore('head');
        for(const name of collections){
          const table=r.result.objectStoreNames.contains(name)?r.transaction!.objectStore(name):r.result.createObjectStore(name);
          if(!table.indexNames.contains(ORDER_INDEX))table.createIndex(ORDER_INDEX,'order',{unique:true});
        }
      };
      r.onsuccess=()=>{
        const db=r.result;
        db.onversionchange=()=>{db.close();this.connection=undefined;this.cache=undefined;};
        db.onclose=()=>{this.connection=undefined;this.cache=undefined;};
        resolve(db);
      };
      r.onerror=()=>{this.connection=undefined;reject(r.error);};
    });
    return this.connection;
  }
  async close(){
    (await this.connection)?.close();this.connection=undefined;this.cache=undefined;
  }
  private async head(db:IDBDatabase):Promise<Header|undefined>{
    return transaction(db,['head'],'readonly',tx=>request<Header|undefined>(tx.objectStore('head').get('current')));
  }

  private async migrate(db:IDBDatabase){
    if(await this.head(db))return;
    const source=await this.legacy();
    if(source&&(!source.id||!Array.isArray(source.products)||collections.some(k=>source[k]!=null&&!Array.isArray(source[k]))))
      throw failure('LEGACY');
    const digest=source?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(source))))).join('.'):'empty';
    const rows=collections.flatMap(name=>(source?.[name]??[]).map((value,index)=>({name,value,id:key(value,index)})));
    while(true){
      const offset=await transaction(db,stores,'readwrite',async tx=>{
        const head=tx.objectStore('head');
        if(await request(head.get('current')))return null;
        const checkpoint=await request<Checkpoint|undefined>(head.get('migration'));
        const start=checkpoint?.digest===digest?checkpoint.offset:0;
        if(!start)for(const name of collections)tx.objectStore(name).clear();
        const batch=rows.slice(start,start+migrationBatch);
        const end=start+batch.length;
        // add() rejects duplicates. Verify the actual cloned values before advancing.
        const reads=batch.map(({name,value,id},i)=>{
          const table=tx.objectStore(name);
          table.add({value,order:start+i},id);
          return request<Stored>(table.get(id));
        });
        const saved=await Promise.all(reads);
        if(saved.some((r,i)=>r.order!==start+i||JSON.stringify(r.value)!==JSON.stringify(batch[i]!.value)))throw failure('VERIFY');
        if(end<rows.length){
          head.put({digest,offset:end},'migration');
          return end;
        }
        const sizes=counts(source);
        const actual=await Promise.all(collections.map(k=>request(tx.objectStore(k).count())));
        if(actual.some((n,i)=>n!==sizes[collections[i]!]))throw failure('COUNT');
        const header:Header={version:1,revision:0,meta:metadata(source),counts:sizes,sequence:end,present:collections.filter(k=>source?.[k]!=null)};
        head.put(header,'current');
        head.delete('migration');
        return null;
      });
      if(offset===null)return;
      this.onBatch?.(offset);
    }
  }

  private async ready(){
    const db=await this.open();
    if(!this.cache){
      this.preparing??=this.migrate(db).finally(()=>{this.preparing=undefined;});
      await this.preparing;
    }
    return db;
  }
  async summary(){
    const head=await this.head(await this.ready());
    if(!head)throw failure('MISSING');
    return ozonSummary(head.meta,head.counts.products,head.revision,head.counts.sellers);
  }
  async product(sku:string){
    return transaction(await this.ready(),['products'],'readonly',async tx=>{
      const stored=await request<Stored|undefined>(tx.objectStore('products').get(sku));
      return stored?.value as OzonSession['products'][number]|undefined;
    });
  }
  /** Open all four row sets on one authoritative revision. Version 1
   * optional arrays are represented as empty views, not recreated fields.
   * Global row orders may have holes after deletion, so page by the last
   * indexed order rather than assuming contiguous offsets. */
  async openCollections(expectedId?:string,pageSize=PAGE_SIZE):Promise<RecordingReadView<OzonRecordingMeta>|null>{
    if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>1024)throw failure('PAGE_SIZE');
    const db=await this.ready();
    const header=await transaction(db,stores,'readonly',async tx=>{
      const current=await request<Header|undefined>(tx.objectStore('head').get('current'));
      if(!current)throw failure('MISSING');
      if(!current.meta)return null;
      if(expectedId!==undefined&&current.meta.id!==expectedId)throw failure('EXPORT_CHANGED');
      if(!current.present.includes('products')||!Number.isSafeInteger(current.sequence)||current.sequence<0)throw failure('COUNT');
      for(const name of collections){
        const count=current.counts[name],table=tx.objectStore(name);
        if(!Number.isSafeInteger(count)||count<0||(!current.present.includes(name)&&count!==0))throw failure('COUNT');
        const index=table.index(ORDER_INDEX);
        if(await request(table.count())!==count||await request(index.count())!==count)throw failure('COUNT');
      }
      return current;
    });
    if(!header?.meta)return null;
    const meta=header.meta,revision=header.revision;
    const verify=async(tx:IDBTransaction)=>{
      const current=await request<Header|undefined>(tx.objectStore('head').get('current'));
      if(!current?.meta||current.revision!==revision||current.meta.id!==meta.id)throw failure('EXPORT_CHANGED');
    };
    return {meta,revision,collection<R>(name:string){
      if(!collections.includes(name as Collection))throw failure('INVALID_COLLECTION');
      const collection=name as Collection,count=header.counts[collection];
      return {meta,revision,count,pages:async function*(){
        let last=-1,seen=0;
        while(seen<count){
          const size=Math.min(pageSize,count-seen);
          const page=await transaction(db,['head',collection],'readonly',async tx=>{
            await verify(tx);
            const rows=await request<Stored[]>(tx.objectStore(collection).index(ORDER_INDEX).getAll(IDBKeyRange.lowerBound(last,true),size+1));
            if(rows.length<size||rows.length>size+1||(seen+size===count&&rows.length!==size))throw failure('COUNT');
            const batch=rows.slice(0,size);
            for(const row of batch){
              if(!Number.isSafeInteger(row.order)||row.order<=last||row.order>=header.sequence)throw failure('ORDER');
              last=row.order;
            }
            return batch.map(row=>row.value as R);
          });
          seen+=page.length;yield page;
        }
        // Even a zero-row collection verifies the revision before success.
        await transaction(db,['head'],'readonly',verify);
      }};
    }};
  }
  /** Callers must treat returned snapshots as immutable. Cross-context readers compare revisions. */
  async read():Promise<OzonSession|null>{
    const snapshot=await transaction(await this.ready(),stores,'readonly',async tx=>{
      const header=await request<Header>(tx.objectStore('head').get('current'));
      if(this.cache?.header.revision===header.revision)return this.cache;
      if(!header.meta)return {header,session:null};
      const session={...header.meta} as OzonSession;
      await Promise.all(header.present.map(async name=>{
        const rows=await request<Stored[]>(tx.objectStore(name).getAll());
        if(rows.length!==header.counts[name])throw failure('COUNT');
        Object.assign(session,{[name]:rows.sort((a,b)=>a.order-b.order).map(r=>r.value)});
      }));
      return {header,session};
    });
    if(!this.cache||this.cache.header.revision<=snapshot.header.revision)this.cache=snapshot;
    return snapshot.session;
  }

  /** Optimistic write fence. A stale background may never overwrite a newer claim. */
  async commit(previous:OzonSession|null,session:OzonSession|null){
    const base=this.cache;
    if(!base||base.session!==previous)throw failure('STALE');
    const header:Header={...base.header,revision:base.header.revision+1,meta:metadata(session),counts:counts(session),present:collections.filter(k=>session?.[k]!=null)};
    const writes=await transaction(await this.open(),stores,'readwrite',async tx=>{
      const head=tx.objectStore('head');
      const current=await request<Header>(head.get('current'));
      if(current.revision!==base.header.revision)throw failure('STALE');
      let changed=0;
      const reset=previous?.id!==session?.id;
      if(reset)header.sequence=0;
      for(const name of collections){
        const table=tx.objectStore(name);
        if(reset)table.clear();
        else if(previous?.[name]===session?.[name])continue;
        const before=new Map<string,Row>();
        if(!reset)previous?.[name]?.forEach((value,i)=>before.set(key(value,i),value));
        const edits:Promise<void>[]=[];
        session?.[name]?.forEach((value,i)=>{
          const id=key(value,i),old=before.get(id);
          before.delete(id);
          if(old===value)return;
          changed++;
          if(!old)table.add({value,order:header.sequence++},id);
          else edits.push(request<Stored>(table.get(id)).then(row=>{table.put({value,order:row.order},id);}));
        });
        for(const id of before.keys()){table.delete(id);changed++;}
        await Promise.all(edits);
      }
      head.put(header,'current');
      return changed;
    });
    this.cache={header,session};
    return {summary:ozonSummary(header.meta,header.counts.products,header.revision,header.counts.sellers),writes};
  }

  /** Persist a queue lease with one addressed row write. Claim/release traffic
   * must not diff every product and queue entry on each worker transition. */
  async patchListingLease(previous:OzonSession,job:OzonListingJob,lease:JobLease|undefined){
    const base=this.cache;
    if(!base||base.session!==previous||!previous.listingQueue)throw failure('STALE');
    const index=previous.listingQueue.indexOf(job);
    if(index<0)throw failure('STALE_JOB');
    const task=job;
    const queue=previous.listingQueue.slice(),updated={...task,lease};queue[index]=updated;
    const session={...previous,listingQueue:queue};
    const header={...base.header,revision:base.header.revision+1};
    await transaction(await this.open(),['head','listingQueue'],'readwrite',async tx=>{
      const current=await request<Header>(tx.objectStore('head').get('current'));
      if(current.revision!==base.header.revision||current.meta?.id!==previous.id)throw failure('STALE');
      const row=await request<Stored|undefined>(tx.objectStore('listingQueue').get(task.sku));
      if(!row||JSON.stringify(row.value)!==JSON.stringify(task))throw failure('STALE_JOB');
      tx.objectStore('listingQueue').put({order:row.order,value:updated},task.sku);
      tx.objectStore('head').put(header,'current');
    });
    this.cache={header,session};
    return {summary:ozonSummary(header.meta,header.counts.products,header.revision,header.counts.sellers),writes:1,visitedRows:1,session};
  }
}
