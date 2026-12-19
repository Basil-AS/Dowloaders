import {
  deserializeSnapshotValue,
  serializeSnapshotValue,
  verifyIndexedDbSnapshot,
  SNAPSHOT_DATABASES,
  SNAPSHOT_DEFAULT_MAX_BYTES,
  type IndexedDbSnapshot,
  type SnapshotDatabase,
  type SnapshotStore,
} from './indexeddb-snapshot';

type PreparedRecord = {key: IDBValidKey; value: unknown};
type PreparedStore = Omit<SnapshotStore, 'records'> & {records: PreparedRecord[]};
type PreparedDatabase = Omit<SnapshotDatabase, 'stores'> & {stores: PreparedStore[]};
type StoreDefinition = Pick<SnapshotStore,'name'|'keyPath'|'autoIncrement'|'indexes'>;
type Plan = {database: PreparedDatabase; state: 'absent'|'empty'|'matches'|'write'};
export type RestoreCoreOptions = {
  maxBytes?: number;
  /** Required code-owned allowlist for database/store versions and exact schemas. */
  assertSchemaSupported: (snapshot:IndexedDbSnapshot) => Promise<void>;
  /** Required gate: reject relevant legacy records before the first destination write. */
  assertLegacySourcesSafe: (snapshot:IndexedDbSnapshot,destinationNames:readonly string[]) => Promise<void>;
};

export type RestoreResult = {
  status: 'complete';
  restoredDatabases: string[];
  skippedDatabases: string[];
};
export type RestoreFailureStatus = 'failed'|'partial';
export class IndexedDbRestoreError extends Error {
  readonly status: RestoreFailureStatus;
  constructor(readonly code: string, readonly failedDatabase: string|null,
    readonly completedDatabases: readonly string[], readonly uncertainDatabase:string|null=null, cause?: unknown) {
    super(`IDB_RESTORE_${code}`, {cause});
    this.name = 'IndexedDbRestoreError';
    this.status = completedDatabases.length||uncertainDatabase ? 'partial' : 'failed';
  }
}
class CommittedUnverifiedError extends Error {
  constructor(readonly database:string,cause:unknown){super('IDB_RESTORE_POST_VERIFY',{cause});}
}

const fail = (code:string)=>Error(`IDB_RESTORE_${code}`);
const encoder = new TextEncoder();
const typedArrayNames=new Set(['Int8Array','Uint8Array','Uint8ClampedArray','Int16Array','Uint16Array','Int32Array','Uint32Array','Float32Array','Float64Array',
  ...(typeof BigInt64Array==='undefined'?[]:['BigInt64Array']),...(typeof BigUint64Array==='undefined'?[]:['BigUint64Array'])]);
const digest = async (text:string) => {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text)));
  return [...hash].map(byte=>byte.toString(16).padStart(2,'0')).join('');
};
const jsonEqual = (a:unknown,b:unknown) => JSON.stringify(a)===JSON.stringify(b);

function estimate(value:unknown,seen=new WeakSet<object>(),depth=0):number {
  if(depth>100)throw fail('DEPTH_LIMIT');
  if(value===null||typeof value!=='object')return typeof value==='string'?value.length*6+2:32;
  if(seen.has(value))return 32;
  seen.add(value);
  if(typeof File!=='undefined'&&value instanceof File)return value.size*2+value.name.length*6+160;
  if(value instanceof Blob)return value.size*2+128;
  if(value instanceof ArrayBuffer)return value.byteLength*2+96;
  if(ArrayBuffer.isView(value))return estimate(value.buffer,seen,depth+1)+128;
  if(value instanceof Date||value instanceof RegExp)return 160;
  if(value instanceof Map){let size=128;for(const [key,item] of value)size+=estimate(key,seen,depth+1)+estimate(item,seen,depth+1)+16;return size;}
  if(value instanceof Set){let size=128;for(const item of value)size+=estimate(item,seen,depth+1)+8;return size;}
  if(Array.isArray(value)){let size=128+value.length*48;for(const item of value)size+=estimate(item,seen,depth+1);return size;}
  if(Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw fail('UNSUPPORTED_VALUE');
  let size=128;for(const [key,item] of Object.entries(value))size+=key.length*6+estimate(item,seen,depth+1)+8;return size;
}

function validKey(value:unknown): value is IDBValidKey {
  try { indexedDB.cmp(value as IDBValidKey,value as IDBValidKey);return true; }
  catch { return false; }
}
function validateEncodedValue(value:unknown,depth=0):void {
  if(depth>100)throw fail('DEPTH_LIMIT');
  if(value===null||typeof value==='boolean'||typeof value==='string'||typeof value==='number')return;
  if(Array.isArray(value)){for(const item of value)validateEncodedValue(item,depth+1);return;}
  if(!value||typeof value!=='object')throw fail('INVALID_ENCODED_VALUE');
  const node=value as Record<string,unknown>;
  if(Object.hasOwn(node,'$ref')){
    if(Object.keys(node).length!==1||!Number.isSafeInteger(node.$ref)||Number(node.$ref)<0)throw fail('INVALID_REFERENCE');
    return;
  }
  const type=node.$type;
  if(typeof type!=='string'||!['Number','Undefined','BigInt','ArrayHole','Blob','File','ArrayBuffer','TypedArray','DataView','Date','RegExp','Array','Object','Map','Set'].includes(type))throw fail('UNKNOWN_NODE_TYPE');
  if(type==='TypedArray'&&(typeof node.constructor!=='string'||!typedArrayNames.has(node.constructor)))throw fail('INVALID_VIEW');
  for(const [key,item] of Object.entries(node))if(key!=='$id'&&key!=='$type')validateEncodedValue(item,depth+1);
}
function keyPathValue(value:unknown,path:string):unknown {
  let current=value;
  for(const part of path.split('.')){
    if(current===null||current===undefined||typeof current!=='object')return undefined;
    current=(current as Record<string,unknown>)[part];
  }
  return current;
}
function extractedKey(value:unknown,path:string|string[]):unknown {
  if(Array.isArray(path)){
    const parts=path.map(item=>keyPathValue(value,item));
    return parts.some(item=>!validKey(item))?undefined:parts;
  }
  return keyPathValue(value,path);
}
function indexKeys(value:unknown,index:SnapshotStore['indexes'][number]):IDBValidKey[] {
  const raw=extractedKey(value,index.keyPath);
  const candidates=index.multiEntry&&Array.isArray(raw)?raw:[raw];
  return candidates.filter(validKey);
}

function validateSchema(database:SnapshotDatabase):void {
  if(!(SNAPSHOT_DATABASES as readonly string[]).includes(database.name)||!Number.isSafeInteger(database.version)||database.version<1||!Array.isArray(database.stores))throw fail('INVALID_DATABASE');
  const names=new Set<string>();
  let previousStoreName='';
  for(const store of database.stores){
    if(!store||typeof store.name!=='string'||names.has(store.name)||typeof store.autoIncrement!=='boolean'||
      !(store.keyPath===null||typeof store.keyPath==='string'||Array.isArray(store.keyPath))||!Array.isArray(store.indexes)||!Array.isArray(store.records))throw fail('INVALID_SCHEMA');
    names.add(store.name);
    if(store.name<previousStoreName)throw fail('INVALID_SCHEMA');
    previousStoreName=store.name;
    if(Array.isArray(store.keyPath)&&(!store.keyPath.length||store.keyPath.some(path=>typeof path!=='string'))||
      store.autoIncrement&&(Array.isArray(store.keyPath)||store.keyPath===''))throw fail('INVALID_SCHEMA');
    const indexes=new Set<string>();
    let previousIndexName='';
    for(const index of store.indexes){
      if(!index||typeof index.name!=='string'||indexes.has(index.name)||typeof index.unique!=='boolean'||typeof index.multiEntry!=='boolean'||
        !(typeof index.keyPath==='string'||Array.isArray(index.keyPath))||Array.isArray(index.keyPath)&&(!index.keyPath.length||index.keyPath.some(path=>typeof path!=='string'))||
        index.multiEntry&&Array.isArray(index.keyPath))throw fail('INVALID_SCHEMA');
      indexes.add(index.name);
      if(index.name<previousIndexName)throw fail('INVALID_SCHEMA');
      previousIndexName=index.name;
    }
  }
}

function prepareDatabase(database:SnapshotDatabase):PreparedDatabase {
  validateSchema(database);
  const stores:PreparedStore[]=database.stores.map(store=>{
    if(store.count!==store.records.length)throw fail('COUNT');
    const records:PreparedRecord[]=store.records.map(record=>{
      if(!record||!Object.hasOwn(record,'key')||!Object.hasOwn(record,'value'))throw fail('INVALID_RECORD');
      validateEncodedValue(record.key);
      validateEncodedValue(record.value);
      const key=deserializeSnapshotValue(record.key);
      if(!validKey(key))throw fail('INVALID_KEY');
      const value=deserializeSnapshotValue(record.value);
      if(store.keyPath!==null){
        const inline=extractedKey(value,store.keyPath);
        if(!validKey(inline)||indexedDB.cmp(inline,key)!==0)throw fail('INLINE_KEY_MISMATCH');
      }
      return {key,value};
    });
    for(let i=1;i<records.length;i++)if(indexedDB.cmp(records[i-1]!.key,records[i]!.key)>=0)throw fail('DUPLICATE_OR_UNORDERED_KEY');
    for(const index of store.indexes){
      if(!index.unique)continue;
      const keys=records.flatMap((record,recordIndex)=>indexKeys(record.value,index).map(key=>({key,recordIndex})))
        .sort((a,b)=>indexedDB.cmp(a.key,b.key)||a.recordIndex-b.recordIndex);
      for(let i=1;i<keys.length;i++)if(keys[i-1]!.recordIndex!==keys[i]!.recordIndex&&indexedDB.cmp(keys[i-1]!.key,keys[i]!.key)===0)throw fail('UNIQUE_INDEX_CONFLICT');
    }
    return {...store,records};
  });
  return {...database,stores};
}

function transaction<T>(db:IDBDatabase,names:string[],mode:IDBTransactionMode,run:(tx:IDBTransaction)=>Promise<T>):Promise<T>{
  const tx=db.transaction(names,mode);
  const completed=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??fail('TRANSACTION_ABORT'));});
  return run(tx).then(async value=>{await completed;return value;},async error=>{
    try{tx.abort();}catch{/* already inactive */}
    await completed.catch(()=>{});
    throw error;
  });
}
const request=<T>(request:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error??fail('REQUEST'));
});

function openExisting(name:string):Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    let settled=false;const request=indexedDB.open(name);
    request.onupgradeneeded=()=>{try{request.transaction?.abort();}catch{/* aborted */}};
    request.onsuccess=()=>{if(settled){request.result.close();return;}settled=true;resolve(request.result);};
    request.onerror=()=>{if(settled)return;settled=true;reject(fail('OPEN'));};
    request.onblocked=()=>{if(settled)return;settled=true;reject(fail('OPEN_BLOCKED'));};
  });
}
function openForRestore(database:PreparedDatabase,wasAbsent:boolean):Promise<IDBDatabase>{
  if(!wasAbsent)return openExisting(database.name);
  return new Promise((resolve,reject)=>{
    let settled=false,upgradeError:unknown;const request=indexedDB.open(database.name,database.version);
    request.onupgradeneeded=event=>{
      if(!wasAbsent||event.oldVersion!==0){upgradeError=fail('DESTINATION_CHANGED');try{request.transaction?.abort();}catch{/* aborted */}return;}
      try{
        for(const store of database.stores){
          const created=request.result.createObjectStore(store.name,{keyPath:store.keyPath,autoIncrement:store.autoIncrement});
          for(const index of store.indexes)created.createIndex(index.name,index.keyPath,{unique:index.unique,multiEntry:index.multiEntry});
        }
      }catch(error){upgradeError=error;try{request.transaction?.abort();}catch{/* aborted */}}
    };
    request.onsuccess=()=>{if(settled){request.result.close();return;}settled=true;resolve(request.result);};
    request.onerror=()=>{if(settled)return;settled=true;reject(upgradeError??fail(request.error?.name==='VersionError'?'VERSION':'OPEN'));};
    request.onblocked=()=>{if(settled)return;settled=true;reject(fail('OPEN_BLOCKED'));};
  });
}

function actualSchema(db:IDBDatabase):SnapshotDatabase['stores'] {
  return [...db.objectStoreNames].sort().map(name=>{
    const store=db.transaction(name,'readonly').objectStore(name);
    return {name,keyPath:store.keyPath as string|string[]|null,autoIncrement:store.autoIncrement,
      indexes:[...store.indexNames].sort().map(indexName=>{const index=store.index(indexName);return {name:index.name,keyPath:index.keyPath as string|string[],unique:index.unique,multiEntry:index.multiEntry};}),
      count:0,sha256:'',records:[]};
  });
}
function sameSchema(actual:StoreDefinition[],expected:StoreDefinition[]):boolean {
  const strip=(store:StoreDefinition)=>({name:store.name,keyPath:store.keyPath,autoIncrement:store.autoIncrement,indexes:store.indexes});
  return actual.length===expected.length&&actual.every((store,index)=>jsonEqual(strip(store),strip(expected[index]!)));
}
async function readDatabaseSnapshot(db:IDBDatabase,maxBytes:number):Promise<SnapshotDatabase>{
  const schema=actualSchema(db),names=schema.map(store=>store.name),budget={used:0};
  const sources=await new Promise<{name:string;rows:{key:IDBValidKey;value:unknown}[]}[]>((resolve,reject)=>{
    if(!names.length){resolve([]);return;}
    const tx=db.transaction(names,'readonly'),result=names.map(name=>({name,rows:[] as {key:IDBValidKey;value:unknown}[]}));
    let readError:unknown;tx.onabort=tx.onerror=()=>reject(readError??fail('READ'));tx.oncomplete=()=>resolve(result);
    names.forEach((name,index)=>{
      const cursorRequest=tx.objectStore(name).openCursor();cursorRequest.onerror=()=>{try{tx.abort();}catch{/* inactive */}};
      cursorRequest.onsuccess=()=>{const cursor=cursorRequest.result;if(!cursor)return;
        try{budget.used+=estimate(cursor.primaryKey)+estimate(cursor.value)+32;if(budget.used>maxBytes)throw fail('DESTINATION_TOO_LARGE');
          result[index]!.rows.push({key:cursor.primaryKey,value:cursor.value});cursor.continue();
        }catch(error){readError=error;try{tx.abort();}catch{/* inactive */}}
      };
    });
  });
  const stores:SnapshotStore[]=[];
  for(const source of sources){
    const definition=schema.find(store=>store.name===source.name)!;
    const records=[];
    for(const row of source.rows)records.push({key:await serializeSnapshotValue(row.key,maxBytes),value:await serializeSnapshotValue(row.value,maxBytes)});
    const data={name:definition.name,keyPath:definition.keyPath,autoIncrement:definition.autoIncrement,indexes:definition.indexes};
    stores.push({...data,count:records.length,sha256:await digest(JSON.stringify({definition:data,records})),records});
  }
  return {name:db.name,version:db.version,stores};
}
function matchesTarget(actual:SnapshotDatabase,target:PreparedDatabase):boolean {
  if(actual.stores.length!==target.stores.length)return false;
  return actual.stores.every((store,index)=>{
    const expected=target.stores[index]!;
    return store.name===expected.name&&store.count===expected.count&&store.sha256===expected.sha256&&
      jsonEqual({name:store.name,keyPath:store.keyPath,autoIncrement:store.autoIncrement,indexes:store.indexes},
        {name:expected.name,keyPath:expected.keyPath,autoIncrement:expected.autoIncrement,indexes:expected.indexes});
  });
}
function countsOnly(db:IDBDatabase):Promise<number[]> {
  const names=[...db.objectStoreNames];
  if(!names.length)return Promise.resolve([]);
  return transaction(db,names,'readonly',async tx=>Promise.all(names.map(name=>request(tx.objectStore(name).count()))));
}

async function inspect(database:PreparedDatabase,exists:boolean,maxBytes:number):Promise<Plan>{
  if(!exists)return {database,state:'absent'};
  const db=await openExisting(database.name);
  try{
    const schema=actualSchema(db);
    if(!sameSchema(schema,database.stores))throw fail('SCHEMA_MISMATCH');
    const counts=await countsOnly(db);
    if(counts.every(count=>count===0))return {database,state:'empty'};
    const actual=await readDatabaseSnapshot(db,maxBytes);
    if(matchesTarget(actual,database))return {database,state:'matches'};
    throw fail('DESTINATION_NOT_EMPTY');
  }finally{db.close();}
}

async function writeDatabase(database:PreparedDatabase,wasAbsent:boolean,maxBytes:number):Promise<'restored'|'skipped'>{
  const db=await openForRestore(database,wasAbsent);
  try{
    const schema=actualSchema(db);
    if(!sameSchema(schema,database.stores))throw fail('SCHEMA_MISMATCH');
    const stores=database.stores.map(store=>store.name);
    if(!stores.length){
      const actual=await readDatabaseSnapshot(db,maxBytes);
      if(!matchesTarget(actual,database))throw fail('DESTINATION_CHANGED');
      return 'skipped';
    }
    const counts=await transaction(db,stores,'readwrite',async tx=>{
      const counts=await Promise.all(stores.map(name=>request(tx.objectStore(name).count())));
      if(counts.every(count=>count===0)){
        for(const store of database.stores){
          const table=tx.objectStore(store.name);
          for(const record of store.records){
            if(store.keyPath===null)table.add(record.value,record.key);
            else table.add(record.value);
          }
        }
        return {state:'inserted' as const};
      }
      return {state:'check' as const};
    });
    if(counts.state==='check'){
      const actual=await readDatabaseSnapshot(db,maxBytes);
      if(matchesTarget(actual,database))return 'skipped';
      throw fail('DESTINATION_CHANGED');
    }
  }finally{db.close();}
  const verifyDb=await openExisting(database.name);
  try{
    if(!sameSchema(actualSchema(verifyDb),database.stores))throw fail('POST_SCHEMA_MISMATCH');
    const actual=await readDatabaseSnapshot(verifyDb,maxBytes);
    if(!matchesTarget(actual,database))throw fail('POST_VERIFY');
  }catch(error){
    throw new CommittedUnverifiedError(database.name,error);
  }finally{verifyDb.close();}
  return 'restored';
}

/** Restore verified snapshots only into absent or schema-identical empty databases. */
/** @internal Low-level restore engine. Product callers must use indexeddb-restore.ts. */
export async function restoreIndexedDbSnapshotCore(input:Uint8Array|string,options:RestoreCoreOptions):Promise<RestoreResult>{
  const maxBytes=options.maxBytes??SNAPSHOT_DEFAULT_MAX_BYTES;
  const snapshot:IndexedDbSnapshot=await verifyIndexedDbSnapshot(input,maxBytes);
  if(typeof options.assertSchemaSupported!=='function')throw fail('SCHEMA_GATE_REQUIRED');
  await options.assertSchemaSupported(snapshot);
  // Decode and validate the entire archive before enumerating or opening a target database.
  const prepared=snapshot.databases.map(prepareDatabase);
  const completed:string[]=[],restored:string[]=[],skipped:string[]=[];
  let failedDatabase:string|null=null;
  try{
    if(typeof indexedDB.databases!=='function')throw fail('ENUMERATION_UNSUPPORTED');
    const catalog=await indexedDB.databases();
    const existing=new Map((catalog??[]).filter(info=>info.name).map(info=>[info.name!,info.version]));
    const plans:Plan[]=[];
    for(const database of prepared){
      failedDatabase=database.name;
      plans.push(await inspect(database,existing.has(database.name),maxBytes));
    }
    if(typeof options.assertLegacySourcesSafe!=='function')throw fail('LEGACY_PREFLIGHT_REQUIRED');
    const destinations=plans.filter(plan=>plan.state==='absent'||plan.state==='empty').map(plan=>plan.database.name);
    try{await options.assertLegacySourcesSafe(snapshot,destinations);}catch(error){throw fail('LEGACY_CONFLICT');}
    for(const plan of plans){
      failedDatabase=plan.database.name;
      if(plan.state==='matches'){skipped.push(plan.database.name);completed.push(plan.database.name);continue;}
      const outcome=await writeDatabase(plan.database,plan.state==='absent',maxBytes);
      if(outcome==='skipped')skipped.push(plan.database.name);else restored.push(plan.database.name);
      completed.push(plan.database.name);
    }
    return {status:'complete',restoredDatabases:restored,skippedDatabases:skipped};
  }catch(error){
    const code=error instanceof Error&&error.message.startsWith('IDB_RESTORE_')?error.message.slice('IDB_RESTORE_'.length):
      error instanceof DOMException&&error.name==='QuotaExceededError'?'QUOTA_EXCEEDED':
      error instanceof CommittedUnverifiedError?'POST_VERIFY':'FAILED';
    const uncertain=error instanceof CommittedUnverifiedError?error.database:null;
    throw new IndexedDbRestoreError(code,failedDatabase,completed,uncertain,error);
  }
}
