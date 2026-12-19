// @vitest-environment node
import 'fake-indexeddb/auto';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {serializeIndexedDbSnapshot,verifyIndexedDbSnapshot,SNAPSHOT_DATABASES,SNAPSHOT_FORMAT,SNAPSHOT_FORMAT_VERSION} from './indexeddb-snapshot';

const decode=(bytes:Uint8Array)=>JSON.parse(new TextDecoder().decode(bytes));
const removeDatabase=(name:string)=>new Promise<void>((resolve,reject)=>{
  const request=indexedDB.deleteDatabase(name);request.onsuccess=()=>resolve();request.onerror=()=>reject(request.error);
});
const createDatabase=(name:string,stores:Record<string,{key:string;value:unknown}[]>,version=1)=>new Promise<void>((resolve,reject)=>{
  const request=indexedDB.open(name,version);
  request.onupgradeneeded=()=>{
    for(const [storeName,rows] of Object.entries(stores)){
      const store=request.result.createObjectStore(storeName);
      for(const row of rows)store.put(row.value,row.key);
    }
  };
  request.onsuccess=()=>{request.result.close();resolve();};request.onerror=()=>reject(request.error);
});

afterEach(async()=>{
  for(const name of SNAPSHOT_DATABASES)await removeDatabase(name);
  await removeDatabase('fas-unknown-test-db');
  vi.restoreAllMocks();
});

describe('read-only IndexedDB snapshot',()=>{
  it('only serializes existing allowlisted databases and never opens an unknown name',async()=>{
    await createDatabase('fas-export-inbox',{files:[{key:'one',value:{name:'one.txt'}}]});
    await createDatabase('fas-unknown-test-db',{secret:[{key:'private',value:'must not be read'}]});
    const open=vi.spyOn(indexedDB,'open');
    const snapshot=decode(await serializeIndexedDbSnapshot({now:()=>new Date('2026-01-02T03:04:05.000Z')}));
    expect(snapshot.manifest).toMatchObject({format:SNAPSHOT_FORMAT,version:SNAPSHOT_FORMAT_VERSION,createdAt:'2026-01-02T03:04:05.000Z'});
    expect(snapshot.databases.map((db:{name:string})=>db.name)).toEqual(['fas-export-inbox']);
    expect(open.mock.calls.map(([name])=>name)).toEqual(['fas-export-inbox']);
    expect(JSON.stringify(snapshot)).not.toContain('must not be read');
  });

  it('returns an empty, versioned snapshot without probing or creating absent databases',async()=>{
    const before=await indexedDB.databases(),open=vi.spyOn(indexedDB,'open');
    const snapshot=decode(await serializeIndexedDbSnapshot());
    expect(snapshot.databases).toEqual([]);
    expect(snapshot.manifest.databases).toEqual([]);
    expect(open).not.toHaveBeenCalled();
    expect(await indexedDB.databases()).toEqual(before);
  });

  it('preserves Blob and ArrayBuffer bytes in the encoded snapshot',async()=>{
    const blob=new Blob([new Uint8Array([0,1,2,250,255])],{type:'application/octet-stream'});
    const buffer=new Uint8Array([9,8,7]).buffer;
    await createDatabase('fas-export-inbox',{files:[{key:'blob',value:{blob}},{key:'buffer',value:{buffer}}]});
    const snapshot=decode(await serializeIndexedDbSnapshot());
    const records=snapshot.databases[0]!.stores[0]!.records as {key:unknown;value:{entries:[string,{$type:string;bytes:string;mime?:string}][]}}[];
    const byKey=new Map(records.map(record=>[record.key,record.value]));
    const blobNode=byKey.get('blob')!.entries[0]![1],bufferNode=byKey.get('buffer')!.entries[0]![1];
    expect(blobNode).toMatchObject({$type:'Blob',mime:'application/octet-stream'});
    expect([...Uint8Array.from(atob(blobNode.bytes),char=>char.charCodeAt(0))]).toEqual([0,1,2,250,255]);
    expect(bufferNode.$type).toBe('ArrayBuffer');
    expect([...Uint8Array.from(atob(bufferNode.bytes),char=>char.charCodeAt(0))]).toEqual([9,8,7]);
  });

  it('preserves object cycles and shared references as graph references',async()=>{
    const root:{self?:unknown,left?:unknown,right?:unknown}={};
    root.self=root;root.left=root;root.right=root;
    await createDatabase('fas-export-inbox',{files:[{key:'graph',value:root}]});
    const snapshot=decode(await serializeIndexedDbSnapshot());
    const encoded=snapshot.databases[0]!.stores[0]!.records[0]!.value as {$id:number;$type:string;entries:[string,unknown][]};
    const entries=new Map(encoded.entries);
    expect(entries.get('self')).toEqual({$ref:encoded.$id});
    expect(entries.get('left')).toEqual(entries.get('right'));
    expect(entries.get('right')).toMatchObject({$ref:expect.any(Number)});
  });

  it('includes exact per-store counts and verifiable SHA-256 digests',async()=>{
    await createDatabase('fas-export-inbox',{files:[{key:'a',value:{n:1}},{key:'b',value:{n:2}}],meta:[{key:'m',value:{ready:true}}]});
    const snapshot=decode(await serializeIndexedDbSnapshot());
    const db=snapshot.databases[0];
    expect(db.stores.map((store:{name:string;count:number})=>[store.name,store.count])).toEqual([['files',2],['meta',1]]);
    for(const store of db.stores as {name:string;records:unknown[];sha256:string;count:number}[]){
      const bytes=new TextEncoder().encode(JSON.stringify(store.records));
      const hash=await crypto.subtle.digest('SHA-256',bytes);
      expect(store.sha256).toBe([...new Uint8Array(hash)].map(byte=>byte.toString(16).padStart(2,'0')).join(''));
      expect(store.count).toBe(store.records.length);
    }
    expect(snapshot.manifest.totalEncodedBytes).toBe(new TextEncoder().encode(JSON.stringify(snapshot)).byteLength);
    await expect(verifyIndexedDbSnapshot(new TextEncoder().encode(JSON.stringify(snapshot)))).resolves.toMatchObject({manifest:snapshot.manifest});
    const tampered=structuredClone(snapshot),value=tampered.databases[0]!.stores[0]!.records[0]!.value as {$type:string;entries:[string,unknown][]};
    (value.entries[0]![1] as number)+=1;
    await expect(verifyIndexedDbSnapshot(JSON.stringify(tampered))).rejects.toThrow('IDB_SNAPSHOT_CHECKSUM');
  });

  it('fails explicitly when a binary value exceeds the configured encoded-size limit',async()=>{
    await createDatabase('fas-export-inbox',{files:[{key:'large',value:{blob:new Blob([new Uint8Array(2048)])}}]});
    await expect(serializeIndexedDbSnapshot({maxBytes:1024})).rejects.toThrow('IDB_SNAPSHOT_SIZE_LIMIT');
  });

  it('accounts for multiple binary values in one row before reading their bytes',async()=>{
    await createDatabase('fas-export-inbox',{files:[{key:'large',value:{first:new Blob([new Uint8Array(500)]),second:new Blob([new Uint8Array(500)])}}]});
    const arrayBuffer=vi.spyOn(Blob.prototype,'arrayBuffer');
    await expect(serializeIndexedDbSnapshot({maxBytes:1500})).rejects.toThrow('IDB_SNAPSHOT_SIZE_LIMIT');
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it('counts sparse array slots toward the pre-retention size bound',async()=>{
    const sparse=new Array(500);
    await createDatabase('fas-export-inbox',{files:[{key:'sparse',value:sparse}]});
    await expect(serializeIndexedDbSnapshot({maxBytes:1024})).rejects.toThrow('IDB_SNAPSHOT_SIZE_LIMIT');
  });
});
