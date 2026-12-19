import {describe,expect,it} from 'vitest';
import {APP_INDEXEDDB_SCHEMAS,assertSupportedIndexedDbSnapshot} from './indexeddb-schema-registry';
import type {IndexedDbSnapshot,SnapshotStore} from './indexeddb-snapshot';

const snapshot=(name:string,version:number,stores:SnapshotStore[]):IndexedDbSnapshot=>({
  manifest:{format:'dowloaders-indexeddb-snapshot',version:1,createdAt:'2026-01-01T00:00:00.000Z',totalEncodedBytes:0,databases:[{name,version,stores:stores.map(({name,count,sha256})=>({name,count,sha256}))}]},
  databases:[{name,version,stores}],
});
const fromRegistry=(name:string,version:number):SnapshotStore[]=>{
  const schema=APP_INDEXEDDB_SCHEMAS[name]?.find(entry=>entry.version===version);
  if(!schema)throw Error('missing test schema');
  return schema.stores.map(store=>({...store,count:0,sha256:'0'.repeat(64),records:[]}));
};

describe('application IndexedDB schema registry',()=>{
  it('accepts only the exact application-owned schema for each supported database version',async()=>{
    for(const [name,versions] of Object.entries(APP_INDEXEDDB_SCHEMAS))for(const {version} of versions)
      await expect(assertSupportedIndexedDbSnapshot(snapshot(name,version,fromRegistry(name,version)))).resolves.toBeUndefined();
  });
  it('rejects unknown database versions, stores, indexes, key paths and auto-increment',async()=>{
    const original=fromRegistry('fas-recordings-v4',2);
    await expect(assertSupportedIndexedDbSnapshot(snapshot('fas-recordings-v4',99,original))).rejects.toThrow('IDB_SCHEMA_UNSUPPORTED');
    for(const mutate of [
      (stores:SnapshotStore[])=>stores.pop(),
      (stores:SnapshotStore[])=>stores[1]!.indexes.pop(),
      (stores:SnapshotStore[])=>{stores[1]!.keyPath='id';},
      (stores:SnapshotStore[])=>{stores[1]!.autoIncrement=true;},
    ]){
      const changed=structuredClone(original);mutate(changed);
      await expect(assertSupportedIndexedDbSnapshot(snapshot('fas-recordings-v4',2,changed))).rejects.toThrow('IDB_SCHEMA_UNSUPPORTED');
    }
  });
  it('accepts an empty archive without inventing databases',async()=>{
    await expect(assertSupportedIndexedDbSnapshot({
      manifest:{format:'dowloaders-indexeddb-snapshot',version:1,createdAt:'2026-01-01T00:00:00.000Z',totalEncodedBytes:0,databases:[]},databases:[],
    })).resolves.toBeUndefined();
  });
});
