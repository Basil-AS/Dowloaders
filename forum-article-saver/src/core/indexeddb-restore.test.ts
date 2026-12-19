// @vitest-environment node
import 'fake-indexeddb/auto';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {restoreIndexedDbSnapshot as restorePublic} from './indexeddb-restore';
import {restoreIndexedDbSnapshotCore as restoreCore,IndexedDbRestoreError,type RestoreCoreOptions} from './indexeddb-restore-core';
import {serializeIndexedDbSnapshot,SNAPSHOT_DATABASES,type IndexedDbSnapshot,type SnapshotStore} from './indexeddb-snapshot';

type Row={key?:IDBValidKey;value:unknown};
type StoreSpec={name:string;keyPath?:string|string[]|null;autoIncrement?:boolean;indexes?:{name:string;keyPath:string|string[];unique?:boolean;multiEntry?:boolean}[];rows:Row[]};
const allowLegacy=async()=>{};
const allowSchema:RestoreCoreOptions['assertSchemaSupported']=async()=>{}; // Low-level core tests use locally constructed fixture schemas.
const restore=(input:Uint8Array|string,overrides:Partial<RestoreCoreOptions>={})=>restoreCore(input,{
  assertLegacySourcesSafe:allowLegacy,assertSchemaSupported:allowSchema,...overrides,
});
const deleteDatabase=(name:string)=>new Promise<void>((resolve,reject)=>{
  const request=indexedDB.deleteDatabase(name);request.onsuccess=()=>resolve();request.onerror=()=>reject(request.error);
});
async function clearDatabases(){for(const name of SNAPSHOT_DATABASES)await deleteDatabase(name);}
function createDatabase(name:string,stores:StoreSpec[],version=1):Promise<void>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(name,version);
    request.onupgradeneeded=()=>{
      try{
        for(const spec of stores){
          const store=request.result.createObjectStore(spec.name,{keyPath:spec.keyPath??null,autoIncrement:spec.autoIncrement??false});
          for(const index of spec.indexes??[])store.createIndex(index.name,index.keyPath,{unique:index.unique??false,multiEntry:index.multiEntry??false});
          for(const row of spec.rows){if(spec.keyPath==null)store.add(row.value,row.key);else store.add(row.value);}
        }
      }catch(error){request.transaction?.abort();reject(error);}
    };
    request.onsuccess=()=>{request.result.close();resolve();};request.onerror=()=>reject(request.error);
  });
}
async function makeBackup(entries:{name:string;stores:StoreSpec[];version?:number}[]):Promise<Uint8Array>{
  await clearDatabases();
  for(const entry of entries)await createDatabase(entry.name,entry.stores,entry.version??1);
  const bytes=await serializeIndexedDbSnapshot();
  await clearDatabases();
  return bytes;
}
async function reseal(snapshot:IndexedDbSnapshot):Promise<Uint8Array>{
  for(const database of snapshot.databases){
    const manifestDatabase=snapshot.manifest.databases.find(entry=>entry.name===database.name)!;
    for(const store of database.stores){
      const definition={name:store.name,keyPath:store.keyPath,autoIncrement:store.autoIncrement,indexes:store.indexes};
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({definition,records:store.records})));
      store.sha256=[...new Uint8Array(hash)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
      manifestDatabase.stores.find(entry=>entry.name===store.name)!.sha256=store.sha256;
    }
  }
  let bytes=new TextEncoder().encode(JSON.stringify(snapshot));
  for(let i=0;i<4;i++){
    snapshot.manifest.totalEncodedBytes=bytes.byteLength;
    const next=new TextEncoder().encode(JSON.stringify(snapshot));
    if(next.byteLength===bytes.byteLength)return next;
    bytes=next;
  }
  throw Error('test manifest size did not converge');
}
function mutateFirst(node:unknown,predicate:(value:Record<string,unknown>)=>boolean,change:(value:Record<string,unknown>)=>void):boolean{
  if(Array.isArray(node)){for(const value of node)if(mutateFirst(value,predicate,change))return true;return false;}
  if(!node||typeof node!=='object')return false;
  const value=node as Record<string,unknown>;
  if(predicate(value)){change(value);return true;}
  for(const child of Object.values(value))if(mutateFirst(child,predicate,change))return true;
  return false;
}
const catalog=()=>indexedDB.databases();
const seedStores=(suffix:string):StoreSpec[]=>[
  {name:'items',keyPath:'id',indexes:[{name:'byName',keyPath:'name',unique:true}],rows:[{value:{id:'a',name:suffix+'-A',bytes:new Uint8Array([1,2]).buffer}},{value:{id:'b',name:suffix+'-B',bytes:new Uint8Array([3,4]).buffer}}]},
];

afterEach(async()=>{await clearDatabases();vi.restoreAllMocks();});

describe('guarded IndexedDB restore',()=>{
  it('public restore always applies the code-owned schema registry before touching IndexedDB',async()=>{
    const bytes=await makeBackup([{name:'fas-recordings-v4',stores:seedStores('unsupported-fixture')}]);
    const open=vi.spyOn(indexedDB,'open'),databases=vi.spyOn(indexedDB,'databases');
    await expect(restorePublic(bytes,{assertLegacySourcesSafe:allowLegacy})).rejects.toThrow('IDB_SCHEMA_UNSUPPORTED');
    expect(open).not.toHaveBeenCalled();expect(databases).not.toHaveBeenCalled();
  });
  it('decodes the full archive before opening destinations and requires a legacy-source gate',async()=>{
    const bytes=await makeBackup([{name:'fas-recordings-v4',stores:seedStores('source')}]);
    const open=vi.spyOn(indexedDB,'open');
    const preflight=vi.fn(async(_snapshot:IndexedDbSnapshot,names:readonly string[])=>{
      expect(names).toEqual(['fas-recordings-v4']);throw Error('IDB_RESTORE_LEGACY_CONFLICT');
    });
    await expect(restore(bytes,{assertLegacySourcesSafe:preflight}))
      .rejects.toMatchObject({name:'IndexedDbRestoreError',code:'LEGACY_CONFLICT',status:'failed'});
    expect(preflight).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    expect(await catalog()).toEqual([]);
  });

  it('restores absent databases, verifies content, and skips exact matches on retry',async()=>{
    const bytes=await makeBackup([
      {name:'fas-recordings-v4',stores:seedStores('recording')},
      {name:'fas-ozon-v4',stores:[{name:'queue',rows:[{key:'one',value:{sku:'one'}},{key:'two',value:{sku:'two'}}]}]},
    ]);
    const first=await restore(bytes);
    expect(first).toEqual({status:'complete',restoredDatabases:['fas-recordings-v4','fas-ozon-v4'],skippedDatabases:[]});
    const second=await restore(bytes);
    expect(second).toEqual({status:'complete',restoredDatabases:[],skippedDatabases:['fas-recordings-v4','fas-ozon-v4']});
  });

  it('accepts a schema-identical empty destination whose database version differs',async()=>{
    const bytes=await makeBackup([{name:'fas-recordings-v4',stores:seedStores('same'),version:1}]);
    await createDatabase('fas-recordings-v4',seedStores('unused').map(spec=>({...spec,rows:[]})),2);
    const result=await restore(bytes);
    expect(result.restoredDatabases).toEqual(['fas-recordings-v4']);
    expect((await catalog()).find(db=>db.name==='fas-recordings-v4')?.version).toBe(2);
    expect(await restore(bytes)).toMatchObject({skippedDatabases:['fas-recordings-v4']});
  });

  it('rejects a nonempty mismatch globally before writing any other database',async()=>{
    const bytes=await makeBackup([
      {name:'fas-recordings-v4',stores:[{name:'items',rows:[{key:'want',value:{id:'want'}}]}]},
      {name:'fas-ozon-v4',stores:[{name:'items',rows:[{key:'want',value:{id:'want'}}]}]},
    ]);
    await createDatabase('fas-recordings-v4',[{name:'items',rows:[]}]);
    await createDatabase('fas-ozon-v4',[{name:'items',rows:[{key:'other',value:{id:'other'}}]}]);
    const add=vi.spyOn(IDBObjectStore.prototype,'add');
    await expect(restore(bytes))
      .rejects.toMatchObject({code:'DESTINATION_NOT_EMPTY',completedDatabases:[]});
    expect(add).not.toHaveBeenCalled();
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{const request=indexedDB.open('fas-recordings-v4');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
    try{expect(await new Promise<number>(resolve=>{const tx=db.transaction('items','readonly'),request=tx.objectStore('items').count();request.onsuccess=()=>resolve(request.result);})).toBe(0);}
    finally{db.close();}
  });

  it('rejects a schema mismatch even when the destination is empty',async()=>{
    const bytes=await makeBackup([{name:'fas-recordings-v4',stores:[{name:'items',keyPath:'id',rows:[{value:{id:'one'}}]}]}]);
    await createDatabase('fas-recordings-v4',[{name:'items',keyPath:'key',rows:[]}]);
    await expect(restore(bytes)).rejects.toMatchObject({code:'SCHEMA_MISMATCH'});
  });

  it('reports a committed first database as partial, then resumes by skipping it',async()=>{
    const bytes=await makeBackup([
      {name:'fas-recordings-v4',stores:[{name:'items',rows:[{key:'one',value:{id:'one'}}]}]},
      {name:'fas-ozon-v4',stores:[{name:'items',rows:[{key:'two',value:{id:'two'}}]}]},
    ]);
    const original=IDBObjectStore.prototype.add;
    const broken=vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,value:unknown,key?:IDBValidKey){
      if(this.transaction.db.name==='fas-ozon-v4')throw new DOMException('Full','QuotaExceededError');
      return original.call(this,value,key);
    });
    const failure=await restore(bytes).catch(error=>error);
    broken.mockRestore();
    expect(failure).toBeInstanceOf(IndexedDbRestoreError);
    expect(failure).toMatchObject({status:'partial',code:'QUOTA_EXCEEDED',failedDatabase:'fas-ozon-v4',completedDatabases:['fas-recordings-v4']});
    const resumed=await restore(bytes);
    expect(resumed).toEqual({status:'complete',restoredDatabases:['fas-ozon-v4'],skippedDatabases:['fas-recordings-v4']});
  });

  it('rejects corrupt bytes before any destination opens',async()=>{
    const bytes=await makeBackup([{name:'fas-recordings-v4',stores:[{name:'items',rows:[{key:'one',value:{id:'one'}}]}]}]);
    const corrupt=bytes.slice();corrupt[corrupt.length-1]=corrupt.at(-1)!^1;
    const open=vi.spyOn(indexedDB,'open');
    await expect(restore(corrupt)).rejects.toThrow();
    expect(open).not.toHaveBeenCalled();
  });

  it('rejects a rehashed but unsafe typed-array constructor before opening a destination',async()=>{
    const bytes=await makeBackup([{name:'fas-recordings-v4',stores:[{name:'items',rows:[{key:'one',value:{view:new Uint8Array([1,2,3])}}]}]}]);
    const snapshot=JSON.parse(new TextDecoder().decode(bytes)) as IndexedDbSnapshot;
    expect(mutateFirst(snapshot.databases[0]!.stores[0]!.records[0]!.value,
      node=>node.$type==='TypedArray',node=>{node['constructor']='constructor';})).toBe(true);
    const forged=await reseal(snapshot),open=vi.spyOn(indexedDB,'open');
    await expect(restore(forged)).rejects.toThrow('IDB_RESTORE_INVALID_VIEW');
    expect(open).not.toHaveBeenCalled();
  });

  it('requires a code-owned schema gate and rejects a re-sealed unsupported schema before any IndexedDB access',async()=>{
    const bytes=await makeBackup([{name:'fas-recordings-v4',stores:[{name:'items',rows:[{key:'one',value:{id:'one'}}]}]}]);
    const snapshot=JSON.parse(new TextDecoder().decode(bytes)) as IndexedDbSnapshot;
    const database=snapshot.databases[0]!,manifestDatabase=snapshot.manifest.databases[0]!;
    const unsupported:SnapshotStore={name:'injected-store',keyPath:null,autoIncrement:false,indexes:[],count:0,sha256:'',records:[]};
    database.stores.push(unsupported);
    manifestDatabase.stores.push({name:unsupported.name,count:0,sha256:''});
    const forged=await reseal(snapshot),open=vi.spyOn(indexedDB,'open'),databases=vi.spyOn(indexedDB,'databases');
    await expect(restore(forged,{assertSchemaSupported:async archive=>{
      if(archive.databases.some(db=>db.stores.some(store=>store.name==='injected-store')))throw Error('IDB_RESTORE_SCHEMA_UNSUPPORTED');
    }})).rejects.toThrow('IDB_RESTORE_SCHEMA_UNSUPPORTED');
    expect(open).not.toHaveBeenCalled();
    expect(databases).not.toHaveBeenCalled();
  });
});
