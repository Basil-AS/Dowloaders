import type {JobLease,PendingJob} from './job-engine';
/** Transactional, row-addressed storage for commerce recordings. Legacy data
 * is copied atomically on first access, and is never deleted by this store. */
export const RECORDING_DB='fas-recordings-v4';
export const RECORDING_DB_VERSION=2;
const ORDER_INDEX='collectionOrder';
export const RECORDING_PAGE_SIZE=128;
export type RecordingValue={id:string};
export interface RecordingCollection<M extends RecordingValue,R>{meta:M;revision:number;count:number;pages:()=>AsyncGenerator<readonly R[]>}
export interface RecordingCollectionRequest {name:string;optional?:boolean}
export interface RecordingReadView<M extends RecordingValue>{
  meta:M;revision:number;
  collection<R>(name:string):RecordingCollection<M,R>;
}
type Meta=Record<string,unknown>;
export interface RecordingState {
  id:string;active:boolean;paused:boolean;lastError:string|null;revision:number;
  productCount:number;rowCount:number;pending:number;failed:number;
  /** All observed products (including listing rows) and seller records, from the header. */
  totalProducts?:number;sellerCount?:number;
  includeListing?:boolean;listingEnabled?:boolean;sourceTabId?:number;generation?:number;scopeHash?:string;
}
type Header={version:1;revision:number;meta:Meta|null;collections:string[];counts:Record<string,number>;summary:RecordingState|null;fastRowBytes?:number};
type Row={namespace:string;collection:string;key:string;order:number;value:unknown};
type CollectionSnapshot={items:unknown[];rows:Map<string,Row>;products:number;pending:number;failed:number};
type Snapshot={header:Header;value:RecordingValue|null;groups:Map<string,CollectionSnapshot>};
const error=(code:string)=>Error('RECORDING_STORAGE_'+code);
const request=<T>(r:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??error('REQUEST'));
});
async function transaction<T>(db:IDBDatabase,mode:IDBTransactionMode,run:(tx:IDBTransaction)=>Promise<T>,stores=['headers','rows']):Promise<T>{
  const tx=db.transaction(stores,mode);
  const completed=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??error('ABORT'));});
  try{const result=await run(tx);await completed;return result;}
  catch(e){try{tx.abort();}catch{}await completed.catch(()=>{});throw e;}
}
const object=(value:unknown):Meta=>value&&typeof value==='object'&&!Array.isArray(value)?value as Meta:{};
const string=(v:unknown)=>typeof v==='string'&&v.length?v:undefined;
function identity(namespace:string,collection:string,value:unknown,index:number):string{
  const row=object(value);
  let id:unknown;
  if(collection==='rows')id=row.key;
  else if(collection==='tasks')id=row.key??row.url;
  else if(collection==='sellers')id=row.storeId??row.id??row.sellerId??row.url;
  else if(namespace==='aliSession')id=JSON.stringify([row.id??null,row.skuId??null]);
  else if(namespace.startsWith('uaeSession:'))id=row.url;
  else id=row.id??row.sku??row.url;
  // Preserve incomplete and duplicate legacy rows rather than silently merging them.
  return string(id)??'legacy-index:'+index;
}
export function summarizeRecording(value:RecordingValue|null,revision:number):RecordingState|null{
  if(!value)return null;
  const meta=object(value);
  const products=Array.isArray(meta.products)?meta.products:[],tasks=Array.isArray(meta.tasks)?meta.tasks:[],rows=Array.isArray(meta.rows)?meta.rows:[];
  return {id:value.id,active:meta.active===true,paused:meta.paused===true,lastError:string(meta.lastError)??null,revision,
    productCount:products.filter(p=>object(p).source==='product').length,rowCount:rows.length,
    pending:tasks.filter(t=>object(t).state==='pending').length,failed:tasks.filter(t=>object(t).state==='failed').length,
    ...(typeof meta.includeListing==='boolean'?{includeListing:meta.includeListing}:{}),
    ...(typeof meta.listingEnabled==='boolean'?{listingEnabled:meta.listingEnabled}:{}),
    ...(typeof meta.sourceTabId==='number'?{sourceTabId:meta.sourceTabId}:{}),
    ...(typeof meta.generation==='number'?{generation:meta.generation}:{}),
    ...(typeof meta.scopeHash==='string'?{scopeHash:meta.scopeHash}:{})};
}
const encoder=new TextEncoder();
const jsonBytes=(v:unknown)=>encoder.encode(JSON.stringify(v)).length;
const rowBytes=(items:readonly unknown[])=>items.reduce<number>((sum,value)=>sum+jsonBytes(value),0);
export type FastAppendFence={id:string;generation:number;revision:number};
export type FastAppendLimits={count:number;bytes:number};
export type FastMetadataPatch=Partial<{active:boolean;paused:boolean;generation:number;sourceTabId:number;scopeHash:string;sourceUrl:string;stoppedAt:string|null;lastError:string|null}>;
const fastPatchKeys=new Set(['active','paused','generation','sourceTabId','scopeHash','sourceUrl','stoppedAt','lastError']);
export interface FastAppendResult {accepted:string[];limit:boolean;summary:RecordingState|null;revision:number;writes:number;pointReads:number;changed:boolean}
function collectionSnapshot(namespace:string,collection:string,items:unknown[]):CollectionSnapshot{
  const rows=new Map<string,Row>(),occurrences=new Map<string,number>();
  let products=0,pending=0,failed=0;
  items.forEach((value,order)=>{
    const base=identity(namespace,collection,value,order),occurrence=occurrences.get(base)??0;
    occurrences.set(base,occurrence+1);
    const key=JSON.stringify([base,occurrence]);
    rows.set(key,{namespace,collection,key,order,value});
    if(collection==='products'&&object(value).source==='product')products++;
    if(collection==='tasks'){
      const state=object(value).state;if(state==='pending')pending++;else if(state==='failed')failed++;
    }
  });
  return {items,rows,products,pending,failed};
}
function split(namespace:string,value:RecordingValue|null,revision:number,previous?:Snapshot):Snapshot{
  const meta=value?{...object(value)}:null,collections:string[]=[],counts:Record<string,number>={},groups=new Map<string,CollectionSnapshot>();
  if(value&&!string(value.id))throw error('INVALID_ID');
  if(meta)for(const collection of namespace.startsWith('fastListing:')?['rows']:['products','sellers','tasks']){
    const items=meta[collection];
    if(items==null)continue;
    if(!Array.isArray(items))throw error('INVALID_COLLECTION');
    delete meta[collection];collections.push(collection);counts[collection]=items.length;
    const old=previous?.groups.get(collection);
    // Session models are immutable. Metadata-only updates and unchanged
    // collections must not rebuild row maps or traverse product payloads.
    groups.set(collection,old&&old.items===items?old:collectionSnapshot(namespace,collection,items));
  }
  const summary=value?summarizeRecording({...meta,id:value.id},revision):null;
  if(summary){
    summary.productCount=groups.get('products')?.products??0;
    summary.pending=groups.get('tasks')?.pending??0;
    summary.failed=groups.get('tasks')?.failed??0;
    summary.rowCount=counts.rows??0;
  }
  const fastRows=groups.get('rows');
  const fastRowBytes=fastRows?(previous&&previous.groups.get('rows')===fastRows?previous.header.fastRowBytes??rowBytes(fastRows.items):rowBytes(fastRows.items)):undefined;
  return {header:{version:1,revision,meta,collections,counts,summary,...(fastRowBytes===undefined?{}:{fastRowBytes})},value,groups};
}
function assemble(header:Header,rows:Row[]):Snapshot{
  if(header.version!==1)throw error('VERSION');
  const value=header.meta?{...header.meta}:null,groups=new Map<string,CollectionSnapshot>();
  if(value){
    const grouped=new Map<string,Row[]>();
    for(const row of rows){const group=grouped.get(row.collection)??[];group.push(row);grouped.set(row.collection,group);}
    for(const name of header.collections){
      const group=grouped.get(name)??[];
      if(group.length!==header.counts[name])throw error('COUNT');
      const items=group.sort((a,b)=>a.order-b.order).map(r=>r.value);
      value[name]=items;
      groups.set(name,collectionSnapshot(group[0]?.namespace??'',name,items));
      // Retain the stored keys rather than assuming an older key algorithm.
      groups.get(name)!.rows=new Map(group.map(row=>[row.key,row]));
    }
    if(rows.length!==Object.values(header.counts).reduce((a,b)=>a+b,0))throw error('COUNT');
  }else if(rows.length)throw error('ORPHAN_ROWS');
  return {header,value:value as RecordingValue|null,groups};
}

/** One database, isolated namespaces, one transaction for data + revision.
 * The background is the sole writer; readers compare the authoritative header. */
export class RecordingStore {
  private connection?:Promise<IDBDatabase>;
  private cache=new Map<string,Snapshot>();
  private preparing=new Map<string,Promise<void>>();
  private prepared=new Set<string>();
  constructor(private legacy:(namespace:string)=>Promise<RecordingValue|null>,private name=RECORDING_DB){}
  private open(){
    if(!this.connection)this.connection=new Promise<IDBDatabase>((resolve,reject)=>{
      const r=indexedDB.open(this.name,RECORDING_DB_VERSION);
      r.onupgradeneeded=event=>{
        if(event.oldVersion<1){
          r.result.createObjectStore('headers');
          const rows=r.result.createObjectStore('rows',{keyPath:['namespace','collection','key']});
          rows.createIndex('namespace','namespace');
        }
        // Index only: existing values and the logical header schema are unchanged.
        if(event.oldVersion<2)r.transaction!.objectStore('rows').createIndex(ORDER_INDEX,['namespace','collection','order']);
      };
      r.onsuccess=()=>{const db=r.result;const reset=()=>{db.close();this.connection=undefined;this.cache.clear();this.prepared.clear();};db.onversionchange=reset;db.onclose=reset;resolve(db);};
      r.onerror=()=>{this.connection=undefined;reject(r.error??error('OPEN'));};
    });
    return this.connection;
  }
  async close(){(await this.connection)?.close();this.connection=undefined;this.cache.clear();this.prepared.clear();}
  private head(db:IDBDatabase,namespace:string){
    return transaction(db,'readonly',tx=>request<Header|undefined>(tx.objectStore('headers').get(namespace)),['headers']);
  }
  private async migrate(db:IDBDatabase,namespace:string){
    if(await this.head(db,namespace))return;
    const source=await this.legacy(namespace);
    const snapshot=split(namespace,source,0);
    await transaction(db,'readwrite',async tx=>{
      const headers=tx.objectStore('headers'),rows=tx.objectStore('rows');
      if(await request(headers.get(namespace)))return;
      for(const group of snapshot.groups.values())for(const row of group.rows.values())rows.add(row);
      const actual=await request<Row[]>(rows.index('namespace').getAll(namespace));
      const restored=assemble(snapshot.header,actual);
      // Verify every migrated row and metadata before publishing the header.
      if(snapshot.groups.size!==restored.groups.size||[...snapshot.groups].some(([name,group])=>{
        const actual=restored.groups.get(name);return !actual||actual.rows.size!==group.rows.size||[...group.rows].some(([key,row])=>JSON.stringify(row)!==JSON.stringify(actual.rows.get(key)));
      }))
        throw error('MIGRATION_VERIFY');
      headers.put(snapshot.header,namespace);
      const saved=await request<Header>(headers.get(namespace));
      if(JSON.stringify(saved)!==JSON.stringify(snapshot.header))throw error('MIGRATION_VERIFY');
    });
  }
  private async ready(namespace:string){
    const db=await this.open();
    if(!this.prepared.has(namespace)){
      let task=this.preparing.get(namespace);
      if(!task){task=this.migrate(db,namespace).then(()=>{this.prepared.add(namespace);}).finally(()=>this.preparing.delete(namespace));this.preparing.set(namespace,task);}
      await task;
    }
    return db;
  }
  async summary(namespace:string):Promise<RecordingState|null>{
    const header=await this.head(await this.ready(namespace),namespace);
    if(!header)throw error('MISSING_HEADER');
    if(!header.summary)return null;
    return {...header.summary,totalProducts:header.counts.products??0,sellerCount:header.counts.sellers??0,
      ...(typeof header.meta?.scopeHash==='string'?{scopeHash:header.meta.scopeHash}:{})};
  }
  async read<T extends RecordingValue>(namespace:string):Promise<T|null>{
    const snapshot=await transaction(await this.ready(namespace),'readonly',async tx=>{
      const header=await request<Header|undefined>(tx.objectStore('headers').get(namespace));
      if(!header)throw error('MISSING_HEADER');
      const cached=this.cache.get(namespace);
      if(cached?.header.revision===header.revision)return cached;
      const rows=await request<Row[]>(tx.objectStore('rows').index('namespace').getAll(namespace));
      return assemble(header,rows);
    });
    const cached=this.cache.get(namespace);
    if(!cached||cached.header.revision<=snapshot.header.revision)this.cache.set(namespace,snapshot);
    return snapshot.value as T|null;
  }
  /** A revision-fenced view with bounded ordered reads. No full snapshot is
   * cached or reconstructed. Each page uses a short readonly transaction;
   * if any writer changes the revision, fail rather than mix snapshots.
   * Consumers must publish output only after the iterator finishes. */
  async openCollection<M extends RecordingValue,R>(namespace:string,collection:string,expectedId?:string,pageSize=RECORDING_PAGE_SIZE):Promise<RecordingCollection<M,R>|null>{
    const view=await this.openCollections<M>(namespace,[{name:collection}],expectedId,pageSize);
    return view?.collection<R>(collection)??null;
  }
  /** Open related collections against one header and revision. Only arrays
   * explicitly marked optional may be absent from an old recording.
   * Check indexed counts in the same transaction, then page independently. */
  async openCollections<M extends RecordingValue>(namespace:string,requests:readonly RecordingCollectionRequest[],expectedId?:string,pageSize=RECORDING_PAGE_SIZE):Promise<RecordingReadView<M>|null>{
    if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>1024)throw error('PAGE_SIZE');
    const allowed=namespace.startsWith('fastListing:')?['rows']:['products','sellers','tasks'];
    const plans=requests.map(({name,optional})=>({name,optional}));
    if(!plans.length||new Set(plans.map(p=>p.name)).size!==plans.length||plans.some(p=>!allowed.includes(p.name)))
      throw error('INVALID_COLLECTION');
    const db=await this.ready(namespace);
    const head=await transaction(db,'readonly',async tx=>{
      const header=await request<Header|undefined>(tx.objectStore('headers').get(namespace));
      if(!header)throw error('MISSING_HEADER');
      if(!header.meta)return null;
      if(expectedId!==undefined&&header.meta.id!==expectedId)throw error('EXPORT_CHANGED');
      const counts=new Map<string,number>(),index=tx.objectStore('rows').index(ORDER_INDEX);
      for(const {name,optional} of plans){
        const present=header.collections.includes(name);
        if(!present&&(!optional||Object.hasOwn(header.counts,name)))throw error('INVALID_COLLECTION');
        const count=present?header.counts[name]:0;
        if(!Number.isSafeInteger(count)||count!<0)throw error('COUNT');
        const range=IDBKeyRange.bound([namespace,name],[namespace,name,[]],false,true);
        if(await request(index.count(range))!==count)throw error('COUNT');
        counts.set(name,count!);
      }
      return {meta:header.meta as unknown as M,id:header.meta.id,revision:header.revision,counts};
    });
    if(!head)return null;
    const verify=async(tx:IDBTransaction)=>{
      const current=await request<Header|undefined>(tx.objectStore('headers').get(namespace));
      if(!current?.meta||current.revision!==head.revision||current.meta.id!==head.id)throw error('EXPORT_CHANGED');
    };
    return {meta:head.meta,revision:head.revision,collection<R>(name:string){
      const count=head.counts.get(name);
      if(count===undefined)throw error('INVALID_COLLECTION');
      return {meta:head.meta,revision:head.revision,count,pages:async function*(){
        for(let offset=0;offset<count;offset+=pageSize){
          const size=Math.min(pageSize,count-offset);
          const page=await transaction(db,'readonly',async tx=>{
            await verify(tx);
            const range=IDBKeyRange.bound([namespace,name,offset],[namespace,name,offset+size-1]);
            const rows=await request<Row[]>(tx.objectStore('rows').index(ORDER_INDEX).getAll(range,size+1));
            if(rows.length!==size||rows.some((row,i)=>row.order!==offset+i))throw error('COUNT');
            return rows.map(row=>row.value as R);
          });
          yield page;
        }
        // Verify even an empty optional collection and the final page.
        await transaction(db,'readonly',verify,['headers']);
      }};
    }};
  }
  /** Control-only mutation: do not reconstruct listing rows or their maps.
   * Fence against concurrent observations and replacement of the recording. */
  async patchFast(namespace:string,expected:FastAppendFence,patch:FastMetadataPatch){
    if(!namespace.startsWith('fastListing:')||Object.keys(patch).some(k=>!fastPatchKeys.has(k)))throw error('PATCH_ARGUMENT');
    const saved=await transaction(await this.ready(namespace),'readwrite',async tx=>{
      const headers=tx.objectStore('headers'),current=await request<Header|undefined>(headers.get(namespace));
      if(!current?.meta||!current.summary||current.summary.id!==expected.id||current.summary.generation!==expected.generation||current.revision!==expected.revision)throw error('STALE');
      if(!current.collections.includes('rows'))throw error('INVALID_COLLECTION');
      const meta={...current.meta,...patch},revision=current.revision+1;
      const summary=summarizeRecording({...meta,id:expected.id},revision)!;
      summary.rowCount=current.counts.rows??0;
      headers.put({...current,meta,summary,revision},namespace);
      return {summary,revision};
    },['headers']);
    if((this.cache.get(namespace)?.header.revision??-1)<=saved.revision)this.cache.delete(namespace);
    return saved;
  }
  /** Replace or clear only an inactive listing namespace. Range deletion
   * and the new header (including a clear tombstone) commit together.
   * Neither the old row payloads nor the row cache are needed. */
  async resetFast(namespace:string,expected:FastAppendFence|null,value:RecordingValue|null){
    if(!namespace.startsWith('fastListing:')||value&&(!Array.isArray(object(value).rows)||(object(value).rows as unknown[]).length!==0||object(value).active!==true))throw error('RESET_ARGUMENT');
    const saved=await transaction(await this.ready(namespace),'readwrite',async tx=>{
      const headers=tx.objectStore('headers'),current=await request<Header|undefined>(headers.get(namespace));
      if(!current)throw error('MISSING_HEADER');
      if(current.summary?.active)throw error('ACTIVE');
      if(expected){
        if(!current.meta||current.summary?.id!==expected.id||current.summary.generation!==expected.generation||current.revision!==expected.revision)throw error('STALE');
      }else if(current.meta)throw error('STALE');
      const next=split(namespace,value,current.revision+1);
      const range=IDBKeyRange.bound([namespace],[namespace,[]],false,true);
      tx.objectStore('rows').delete(range);
      headers.put(next.header,namespace);
      return {summary:next.header.summary,revision:next.header.revision};
    });
    if((this.cache.get(namespace)?.header.revision??-1)<=saved.revision)this.cache.delete(namespace);
    return saved;
  }
  /** Admit a bounded listing batch by primary key, without loading the
   * existing product payloads. Header, byte budget and rows commit atomically.
   * Duplicate acknowledgements are sent only after the transaction completes. */
  async appendFast<T extends {key:string}>(namespace:string,expected:FastAppendFence,incoming:readonly T[],limits:FastAppendLimits):Promise<FastAppendResult>{
    if(!namespace.startsWith('fastListing:')||!Number.isSafeInteger(limits.count)||limits.count<1||!Number.isSafeInteger(limits.bytes)||limits.bytes<1)
      throw error('APPEND_ARGUMENT');
    const result=await transaction(await this.ready(namespace),'readwrite',async tx=>{
      const headers=tx.objectStore('headers'),rows=tx.objectStore('rows');
      const current=await request<Header|undefined>(headers.get(namespace));
      if(!current)throw error('MISSING_HEADER');
      const summary=current.summary;
      const unchanged:FastAppendResult={accepted:[],limit:false,summary,revision:current.revision,writes:0,pointReads:0,changed:false};
      if(!current.meta||!summary?.active||summary.paused||summary.id!==expected.id||summary.generation!==expected.generation||current.revision!==expected.revision)return unchanged;
      if(!current.collections.includes('rows'))throw error('INVALID_COLLECTION');
      const initialCount=current.counts.rows??0;
      let initialBytes=current.fastRowBytes;
      // Upgrade older V4 headers once, without changing their schema or keys.
      if(initialBytes===undefined){
        const legacy=await request<Row[]>(rows.index('namespace').getAll(namespace));
        if(legacy.length!==initialCount)throw error('COUNT');
        initialBytes=rowBytes(legacy.map(row=>row.value));
      }
      let count=initialCount,bytes=initialBytes,pointReads=0;
      const accepted:string[]=[],pending=new Map<string,Row>(),known=new Set<string>();
      const valid=incoming.filter(value=>value&&typeof value.key==='string'&&value.key);
      const keys=[...new Set(valid.map(value=>JSON.stringify([value.key,0])))];
      // Request only primary keys (not product payloads). Schedule a bounded
      // batch of independent lookups together in the same transaction.
      for(let offset=0;offset<keys.length;offset+=128){
        const batch=keys.slice(offset,offset+128);pointReads+=batch.length;
        const found=await Promise.all(batch.map(key=>request(rows.getKey([namespace,'rows',key]))));
        batch.forEach((key,i)=>{if(found[i]!==undefined)known.add(key);});
      }
      for(const value of valid){
        const key=JSON.stringify([value.key,0]);
        if(known.has(key)){accepted.push(value.key);continue;}
        if(count>=limits.count)continue;
        pending.set(key,{namespace,collection:'rows',key,order:count++,value});
        known.add(key);accepted.push(value.key);bytes+=jsonBytes(value);
      }
      let reason:string|null=count>=limits.count?'LISTING_ITEM_LIMIT':null;
      if((pending.size||reason)&&jsonBytes({...current.meta,rows:[]})+bytes+Math.max(0,count-1)>limits.bytes){
        // Keep the entire previously acknowledged collection; do not partly
        // accept a batch that would exceed the existing logical byte budget.
        pending.clear();accepted.length=0;count=initialCount;bytes=initialBytes;reason='LISTING_STORAGE_LIMIT';
      }
      const limit=reason!==null;
      if(!pending.size&&!limit&&current.fastRowBytes!==undefined)return {...unchanged,accepted,pointReads};
      const meta=limit?{...current.meta,paused:true,generation:expected.generation+1,lastError:reason}:current.meta;
      const revision=current.revision+1;
      const nextSummary=summarizeRecording({...meta,id:summary.id},revision)!;nextSummary.rowCount=count;
      for(const row of pending.values())rows.add(row);
      headers.put({...current,revision,meta,counts:{...current.counts,rows:count},summary:nextSummary,fastRowBytes:bytes},namespace);
      return {accepted,limit,summary:nextSummary,revision,writes:pending.size,pointReads,changed:true};
    });
    if(result.changed&&(this.cache.get(namespace)?.header.revision??-1)<=result.revision)this.cache.delete(namespace);
    return result;
  }
  /** Address the exact cached pending task. Lease changes cannot alter
   * identity, state or any other payload; optional pacing commits together.
   * Keep old arrays/maps immutable for readers. Other full mutations still
   * use commit(), which recomputes collection indexes when needed. */
  async patchTaskLease<T extends PendingJob>(namespace:string,session:RecordingValue,task:T,lease:JobLease|undefined,nextRequestAt?:number){
    if(namespace.startsWith('fastListing:')||task.state!=='pending'||nextRequestAt!==undefined&&!Number.isFinite(nextRequestAt))throw error('TASK_PATCH_ARGUMENT');
    const previous=this.cache.get(namespace);
    if(!previous||previous.value!==session||!previous.header.meta||!previous.header.summary)throw error('STALE');
    const group=previous.groups.get('tasks');
    if(!group)throw error('INVALID_COLLECTION');
    const primary=JSON.stringify([identity(namespace,'tasks',task,0),0]);
    let row=group.rows.get(primary);
    // Duplicate legacy identities can have distinct payloads and positions.
    if(row?.value!==task)row=[...group.rows.values()].find(item=>item.value===task);
    if(!row||group.items[row.order]!==task)throw error('STALE_TASK');
    const oldRow=row,updated={...task,lease},nextRow={...oldRow,value:updated};
    const revision=previous.header.revision+1;
    const metadata=nextRequestAt===undefined?{}:{nextRequestAt};
    const header={...previous.header,revision,meta:{...previous.header.meta,...metadata},summary:{...previous.header.summary,revision}};
    await transaction(await this.open(),'readwrite',async tx=>{
      const headers=tx.objectStore('headers'),rows=tx.objectStore('rows');
      const current=await request<Header|undefined>(headers.get(namespace));
      if(current?.revision!==previous.header.revision||current.meta?.id!==session.id)throw error('STALE');
      const saved=await request<Row|undefined>(rows.get([namespace,'tasks',oldRow.key]));
      if(!saved||saved.order!==oldRow.order||JSON.stringify(saved.value)!==JSON.stringify(task))throw error('STALE_TASK');
      rows.put(nextRow);headers.put(header,namespace);
    });
    // Preserve immutable snapshots and do not replace a newer read cache.
    const cached=this.cache.get(namespace);
    if(!cached||cached.header.revision<=previous.header.revision){
      const items=group.items.slice();items[oldRow.order]=updated;
      const rows=new Map(group.rows);rows.set(oldRow.key,nextRow);
      const groups=new Map(previous.groups);groups.set('tasks',{...group,items,rows});
      const value={...session,...metadata,tasks:items};
      this.cache.set(namespace,{header,value,groups});
    }
    return {revision,writes:1,visitedRows:1};
  }
  async commit(namespace:string,value:RecordingValue|null){
    // Writers must have read the current snapshot before computing their mutation.
    const previous=this.cache.get(namespace);
    if(!previous)throw error('READ_REQUIRED');
    const next=split(namespace,value,previous.header.revision+1,previous);
    let visitedRows=0,changedCollections=0;
    const writes=await transaction(await this.open(),'readwrite',async tx=>{
      const headers=tx.objectStore('headers'),rows=tx.objectStore('rows');
      const current=await request<Header|undefined>(headers.get(namespace));
      if(current?.revision!==previous.header.revision)throw error('STALE');
      let changed=0;
      for(const name of new Set([...previous.groups.keys(),...next.groups.keys()])){
        const before=previous.groups.get(name),after=next.groups.get(name);
        if(before===after)continue;
        changedCollections++;
        if(before)for(const [id,old] of before.rows){
          visitedRows++;
          if(!after?.rows.has(id)){rows.delete([namespace,old.collection,old.key]);changed++;}
        }
        if(after)for(const [id,row] of after.rows){
          visitedRows++;
          const old=before?.rows.get(id);
          if(old&&old.order===row.order&&(old.value===row.value||JSON.stringify(old.value)===JSON.stringify(row.value)))continue;
          rows.put(row);changed++;
        }
      }
      headers.put(next.header,namespace);
      return changed;
    });
    this.cache.set(namespace,next);
    return {summary:next.header.summary,revision:next.header.revision,writes,visitedRows,changedCollections};
  }
}
