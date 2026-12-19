import type {OzonSession} from './ozon-session';
import type {RecordingReadView} from './recording-store';
import type {JobLease} from './job-engine';
import type {OzonListingJob} from './ozon-queue-model';

const collections=['products','sellers','listingQueue','mobileCandidates'] as const;
type Collection=typeof collections[number];
type Row=NonNullable<OzonSession[Collection]>[number];
export type OzonRecordingMeta=Omit<OzonSession,Collection>;
type Metadata=OzonRecordingMeta;
type Header={version:1;revision:number;queueRevision?:number;meta:Metadata|null;counts:Record<Collection,number>;sequence:number;present:Collection[];queueMode?:'v2'|'v3';queueControlRevision?:number;queueControlCount?:number;queueControlDigest?:string};
type Stored={order:number;value:Row};
type Checkpoint={digest:string;offset:number};
type Snapshot={header:Header;session:OzonSession|null};
type QueueControlState='ready'|'leased'|'detached';
type QueueControl={sku:string;order:number;state:QueueControlState;generation:number;expiresAt?:number;lease?:JobLease};
type QueueControlMigration={sourceQueueRevision:number;sessionId:string|null;generation:number;asOf:number;count:number;phase:'copy'|'verify';offset:number;lastOrder:number;digest:string;sourceDigest:string};
const stores=['head',...collections];
const migrationBatch=256;
const queueControlStore='listingQueueControl';
const queueControlStateOrder='queueStateOrder';
const queueControlLeaseExpiry='queueLeaseExpiry';
const queueControlBatch=256;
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
function hex(bytes:ArrayBuffer){return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
async function sha256(value:string){return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));}
function queueControl(job:OzonListingJob,order:number,generation:number,asOf:number):QueueControl{
  const lease=job.lease;
  const attached=Number.isSafeInteger(job.tabId)&&job.tabId>=0;
  const state:QueueControlState=!attached?'detached':lease&&lease.generation===generation&&Number.isFinite(lease.expiresAt)&&lease.expiresAt>asOf?'leased':'ready';
  return {sku:job.sku,order,state,generation:lease?.generation??generation,...(lease&&Number.isFinite(lease.expiresAt)?{expiresAt:lease.expiresAt}:{}),...(lease?{lease}:{})};
}
function canonicalQueueControl(row:QueueControl){return JSON.stringify(row);}
async function advanceQueueDigest(previous:string,rows:readonly QueueControl[]){return sha256(previous+'\n'+rows.map(canonicalQueueControl).join('\n'));}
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
      const r=indexedDB.open(this.name,3);
      r.onupgradeneeded=()=>{
        // Version 1 already stores the durable order on every row. Index
        // existing rows in the upgrade transaction; never clear/reimport.
        if(!r.result.objectStoreNames.contains('head'))r.result.createObjectStore('head');
        for(const name of collections){
          const table=r.result.objectStoreNames.contains(name)?r.transaction!.objectStore(name):r.result.createObjectStore(name);
          if(!table.indexNames.contains(ORDER_INDEX))table.createIndex(ORDER_INDEX,'order',{unique:true});
        }
        const controls=r.result.objectStoreNames.contains(queueControlStore)?r.transaction!.objectStore(queueControlStore):r.result.createObjectStore(queueControlStore,{keyPath:'sku'});
        if(!controls.indexNames.contains(queueControlStateOrder))controls.createIndex(queueControlStateOrder,['state','order'],{unique:true});
        if(!controls.indexNames.contains(queueControlLeaseExpiry))controls.createIndex(queueControlLeaseExpiry,['state','expiresAt','order']);
        // Existing v2 recordings get a queue-only fence independent of product
        // edits; this is metadata-only and leaves every legacy payload intact.
        const head=r.transaction!.objectStore('head'),current=head.get('current');
        current.onsuccess=()=>{
          const value=current.result as Header|undefined;
          if(value&&(!Number.isSafeInteger(value.queueRevision)||!value.queueMode))head.put({...value,queueRevision:value.queueRevision??value.revision,queueMode:value.queueMode??'v2'},'current');
        };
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
  /**
   * Prepare the non-authoritative v3 scheduling sidecar. The v2 listingQueue
   * rows remain untouched and authoritative; callers must not use the sidecar
   * for runtime scheduling until this method returns mode:v3.
   */
  async prepareListingQueueControl(options:{batchSize?:number;afterBatch?:(phase:'copy'|'verify',offset:number)=>void|Promise<void>}={}):Promise<{mode:'v3';count:number;digest:string}>{
    const batchSize=options.batchSize??queueControlBatch;
    if(!Number.isSafeInteger(batchSize)||batchSize<1||batchSize>queueControlBatch)throw failure('QUEUE_BATCH_SIZE');
    const db=await this.ready();
    const seed=async(revision:number,sessionId:string|null,generation:number,asOf:number,count:number)=>sha256(JSON.stringify({kind:'ozon-listing-control-v3',revision,sessionId,generation,asOf,count}));
    let active:{header:Header;marker:QueueControlMigration}|null=null;
    for(let attempt=0;attempt<3;attempt++){
      const base=await transaction(db,['head','listingQueue'],'readonly',async tx=>{
        const current=await request<Header|undefined>(tx.objectStore('head').get('current'));
        if(!current)throw failure('MISSING');
        const count=current.counts.listingQueue;
        if(!Number.isSafeInteger(count)||count<0||await request(tx.objectStore('listingQueue').count())!==count)throw failure('COUNT');
        const queueRevision=current.queueRevision??current.revision;
        if(current.queueMode==='v3'&&current.queueControlRevision===queueRevision)return {header:current,marker:null as QueueControlMigration|null};
        const generation=current.meta?.listingGeneration??0,asOf=Date.now();
        return {header:current,marker:{sourceQueueRevision:queueRevision,sessionId:current.meta?.id??null,generation,asOf,count,phase:'copy' as const,offset:0,lastOrder:-1,digest:'',sourceDigest:''}};
      });
      if(base.header.queueMode==='v3'&&base.marker===null)return {mode:'v3',count:base.header.queueControlCount??base.header.counts.listingQueue,digest:base.header.queueControlDigest??''};
      const seedDigest=await seed(base.marker!.sourceQueueRevision,base.marker!.sessionId,base.marker!.generation,base.marker!.asOf,base.marker!.count);
      const snapshot=await transaction(db,['head','listingQueue',queueControlStore],'readwrite',async tx=>{
        const head=tx.objectStore('head'),current=await request<Header|undefined>(head.get('current'));
        if(!current)throw failure('MISSING');
        const count=current.counts.listingQueue,queueRevision=current.queueRevision??current.revision;
        if(queueRevision!==base.marker!.sourceQueueRevision||count!==base.marker!.count)throw failure('QUEUE_SOURCE_CHANGED');
        if(current.queueMode==='v3'&&current.queueControlRevision===queueRevision)return {header:current,marker:null as QueueControlMigration|null};
        let marker=await request<QueueControlMigration|undefined>(head.get('listingQueueControlMigration'));
        if(marker&&marker.sourceQueueRevision===queueRevision&&marker.count===count&&marker.sessionId===(current.meta?.id??null))return {header:current,marker};
        const controls=tx.objectStore(queueControlStore);controls.clear();
        marker={...base.marker!,digest:seedDigest,sourceDigest:seedDigest};
        head.put(marker,'listingQueueControlMigration');
        return {header:current,marker};
      });
      if(snapshot.header.queueMode==='v3'&&snapshot.header.queueControlRevision===(snapshot.header.queueRevision??snapshot.header.revision))return {mode:'v3',count:snapshot.header.queueControlCount??snapshot.header.counts.listingQueue,digest:snapshot.header.queueControlDigest??''};
      if(snapshot.marker){active={header:snapshot.header,marker:snapshot.marker};break;}
    }
    if(!active)throw failure('QUEUE_SOURCE_CHANGED');

    while(active.marker.phase==='copy'&&active.marker.offset<active.marker.count){
      const prepared=await transaction(db,['head','listingQueue'],'readonly',async tx=>{
        const head=tx.objectStore('head'),current=await request<Header>(head.get('current'));
        const marker=await request<QueueControlMigration>(head.get('listingQueueControlMigration'));
        if((current.queueRevision??current.revision)!==active!.marker.sourceQueueRevision||marker.sourceQueueRevision!==active!.marker.sourceQueueRevision)throw failure('QUEUE_SOURCE_CHANGED');
        const range=IDBKeyRange.lowerBound(marker.lastOrder,true);
        const stored=await request<Stored[]>(tx.objectStore('listingQueue').index(ORDER_INDEX).getAll(range,batchSize));
        if(!stored.length||stored.length>batchSize)throw failure('QUEUE_MIGRATION_COUNT');
        const controls=stored.map(row=>{
          const job=row.value as OzonListingJob;
          if(!job||typeof job.sku!=='string'||!job.sku||!Number.isSafeInteger(row.order)||row.order<=marker.lastOrder)throw failure('QUEUE_MIGRATION_ROW');
          return queueControl(job,row.order,marker.generation,marker.asOf);
        });
        const sourceTable=tx.objectStore('listingQueue');
        for(let i=0;i<stored.length;i++){
          const row=stored[i]!,control=controls[i]!;
          const addressed=await request<Stored|undefined>(sourceTable.get(control.sku));
          if(!addressed||addressed.order!==row.order||JSON.stringify(addressed.value)!==JSON.stringify(row.value))throw failure('QUEUE_MIGRATION_KEY');
        }
        return {current,marker,stored,controls};
      });
      const digest=await advanceQueueDigest(prepared.marker.digest,prepared.controls),lastOrder=prepared.stored[prepared.stored.length-1]!.order,offset=prepared.marker.offset+prepared.stored.length;
      const step=await transaction(db,['head','listingQueue',queueControlStore],'readwrite',async tx=>{
        const head=tx.objectStore('head'),current=await request<Header>(head.get('current'));
        const marker=await request<QueueControlMigration>(head.get('listingQueueControlMigration'));
        if((current.queueRevision??current.revision)!==active!.marker.sourceQueueRevision||marker.sourceQueueRevision!==active!.marker.sourceQueueRevision||marker.offset!==prepared.marker.offset||marker.digest!==prepared.marker.digest)throw failure('QUEUE_SOURCE_CHANGED');
        const sourceTable=tx.objectStore('listingQueue'),controlTable=tx.objectStore(queueControlStore);
        const rows=await request<Stored[]>(sourceTable.index(ORDER_INDEX).getAll(IDBKeyRange.lowerBound(marker.lastOrder,true),batchSize));
        if(rows.length!==prepared.stored.length||rows.some((r,i)=>r.order!==prepared.stored[i]!.order||JSON.stringify(r.value)!==JSON.stringify(prepared.stored[i]!.value)))throw failure('QUEUE_SOURCE_CHANGED');
        for(const control of prepared.controls){
          const old=await request<QueueControl|undefined>(controlTable.get(control.sku));
          if(old&&canonicalQueueControl(old)!==canonicalQueueControl(control))throw failure('QUEUE_MIGRATION_CONFLICT');
          controlTable.put(control);
        }
        const next={...marker,offset,lastOrder,digest,sourceDigest:digest};
        head.put(next,'listingQueueControlMigration');
        return {marker:next,header:current};
      });
      active=step;
      await options.afterBatch?.('copy',active.marker.offset);
    }

    if(active.marker.phase==='copy'){
      const marker=active.marker;
      const nextDigest=await seed(marker.sourceQueueRevision,marker.sessionId,marker.generation,marker.asOf,marker.count);
      await transaction(db,['head'],'readwrite',async tx=>{
        const head=tx.objectStore('head'),current=await request<Header>(head.get('current'));
        const latest=await request<QueueControlMigration>(head.get('listingQueueControlMigration'));
        if((current.queueRevision??current.revision)!==marker.sourceQueueRevision||latest.offset!==marker.count)throw failure('QUEUE_SOURCE_CHANGED');
        head.put({...latest,phase:'verify',offset:0,lastOrder:-1,digest:nextDigest},'listingQueueControlMigration');
      });
      const refreshed=await transaction(db,['head'],'readonly',tx=>request<QueueControlMigration>(tx.objectStore('head').get('listingQueueControlMigration')));
      active={...active,marker:refreshed};
    }

    while(active.marker.phase==='verify'&&active.marker.offset<active.marker.count){
      const prepared=await transaction(db,['head','listingQueue',queueControlStore],'readonly',async tx=>{
        const head=tx.objectStore('head'),current=await request<Header>(head.get('current'));
        const marker=await request<QueueControlMigration>(head.get('listingQueueControlMigration'));
        if((current.queueRevision??current.revision)!==marker.sourceQueueRevision||marker.sourceQueueRevision!==active!.marker.sourceQueueRevision)throw failure('QUEUE_SOURCE_CHANGED');
        const stored=await request<Stored[]>(tx.objectStore('listingQueue').index(ORDER_INDEX).getAll(IDBKeyRange.lowerBound(marker.lastOrder,true),batchSize));
        if(!stored.length||stored.length>batchSize)throw failure('QUEUE_MIGRATION_COUNT');
        const table=tx.objectStore(queueControlStore),controls:QueueControl[]=[];
        for(const row of stored){
          const job=row.value as OzonListingJob;
          if(!job||typeof job.sku!=='string'||!job.sku||!Number.isSafeInteger(row.order)||row.order<=marker.lastOrder)throw failure('QUEUE_MIGRATION_ROW');
          const addressed=await request<Stored|undefined>(tx.objectStore('listingQueue').get(job.sku));
          const control=await request<QueueControl|undefined>(table.get(job.sku));
          const expected=queueControl(job,row.order,marker.generation,marker.asOf);
          if(!addressed||addressed.order!==row.order||JSON.stringify(addressed.value)!==JSON.stringify(row.value)||!control||canonicalQueueControl(control)!==canonicalQueueControl(expected))throw failure('QUEUE_MIGRATION_VERIFY');
          controls.push(control);
        }
        return {current,marker,stored,controls};
      });
      const digest=await advanceQueueDigest(prepared.marker.digest,prepared.controls),lastOrder=prepared.stored[prepared.stored.length-1]!.order;
      const step={...prepared.marker,offset:prepared.marker.offset+prepared.stored.length,lastOrder,digest};
      const saved=await transaction(db,['head'],'readwrite',async tx=>{
        const head=tx.objectStore('head'),current=await request<Header>(head.get('current'));
        const marker=await request<QueueControlMigration>(head.get('listingQueueControlMigration'));
        if((current.queueRevision??current.revision)!==step.sourceQueueRevision||marker.phase!=='verify'||marker.offset!==active!.marker.offset||marker.digest!==active!.marker.digest)throw failure('QUEUE_SOURCE_CHANGED');
        head.put(step,'listingQueueControlMigration');
        return step;
      });
      active={header:active.header,marker:saved};
      await options.afterBatch?.('verify',active.marker.offset);
    }

    const final=await transaction(db,['head','listingQueue',queueControlStore],'readwrite',async tx=>{
      const head=tx.objectStore('head'),current=await request<Header>(head.get('current'));
      const marker=await request<QueueControlMigration>(head.get('listingQueueControlMigration'));
      const queue=tx.objectStore('listingQueue'),controls=tx.objectStore(queueControlStore);
      const [queueCount,controlCount,indexCount]=await Promise.all([request(queue.count()),request(controls.count()),request(controls.index(queueControlStateOrder).count())]);
      if((current.queueRevision??current.revision)!==marker.sourceQueueRevision||marker.phase!=='verify'||marker.offset!==marker.count||marker.digest!==marker.sourceDigest||queueCount!==marker.count||controlCount!==marker.count||indexCount!==marker.count||current.counts.listingQueue!==marker.count)throw failure('QUEUE_MIGRATION_VERIFY');
      const updated={...current,queueMode:'v3' as const,queueControlRevision:marker.sourceQueueRevision,queueControlCount:controlCount,queueControlDigest:marker.digest};
      head.put(updated,'current');head.delete('listingQueueControlMigration');
      return updated;
    });
    this.cache=undefined;
    return {mode:'v3',count:final.queueControlCount!,digest:final.queueControlDigest!};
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
      const header:Header={version:1,revision:0,queueRevision:0,queueMode:'v2',meta:metadata(source),counts:sizes,sequence:end,present:collections.filter(k=>source?.[k]!=null)};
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
        // The durable order index already yields rows in append order. Avoid
        // materializing and sorting a second 10k-row array on every snapshot.
        const rows=await request<Stored[]>(tx.objectStore(name).index(ORDER_INDEX).getAll());
        if(rows.length!==header.counts[name])throw failure('COUNT');
        Object.assign(session,{[name]:rows.map(r=>r.value)});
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
    const reset=previous?.id!==session?.id;
    const queueChanged=reset||previous?.listingQueue!==session?.listingQueue||previous?.listingGeneration!==session?.listingGeneration;
    const header:Header={...base.header,revision:base.header.revision+1,queueRevision:(base.header.queueRevision??base.header.revision)+(queueChanged?1:0),...(queueChanged?{queueMode:'v2' as const}:{}),meta:metadata(session),counts:counts(session),present:collections.filter(k=>session?.[k]!=null)};
    const writes=await transaction(await this.open(),stores,'readwrite',async tx=>{
      const head=tx.objectStore('head');
      const current=await request<Header>(head.get('current'));
      if(current.revision!==base.header.revision)throw failure('STALE');
      let changed=0;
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
    const header={...base.header,revision:base.header.revision+1,queueRevision:(base.header.queueRevision??base.header.revision)+1,queueMode:'v2' as const};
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
