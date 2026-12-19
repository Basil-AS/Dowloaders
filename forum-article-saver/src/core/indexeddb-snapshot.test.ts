// @vitest-environment node
import 'fake-indexeddb/auto';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {deserializeSnapshotValue,serializeIndexedDbSnapshot,serializeSnapshotValue,verifyIndexedDbSnapshot,SNAPSHOT_DATABASES,SNAPSHOT_FORMAT,SNAPSHOT_FORMAT_VERSION} from './indexeddb-snapshot';
import {indexedDbBackupFilename,prepareIndexedDbBackup} from './indexeddb-backup';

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
  it('decodes supported structured-clone values, cycles, sparse arrays and safe object keys',async()=>{
    const root:{self?:unknown,values?:unknown[],map?:Map<unknown,unknown>,set?:Set<unknown>,own?:unknown}={};
    const sparse=new Array(3);sparse[1]=undefined;
    const bytes=new Uint8Array([0,5,255]);
    root.self=root;
    root.values=[NaN,Infinity,-Infinity,12n,new Date('2024-01-02T03:04:05.000Z'),/ab+/gi,
      new Blob([bytes],{type:'application/octet-stream'}),new DataView(bytes.buffer,1,2),sparse];
    root.map=new Map<unknown,unknown>([['shared',root],['value',bytes.subarray(1)]]);
    root.set=new Set([root,'entry']);
    root.own=Object.fromEntries([['__proto__',{safe:true}],['constructor','plain']]);
    const restored=deserializeSnapshotValue(await serializeSnapshotValue(root)) as typeof root;
    expect(restored.self).toBe(restored);
    expect(restored.values?.slice(0,6)).toMatchObject([Number.NaN,Infinity,-Infinity,12n,new Date('2024-01-02T03:04:05.000Z'),/ab+/gi]);
    expect(restored.values?.[6]).toEqual(new Blob([bytes],{type:'application/octet-stream'}));
    expect([...new Uint8Array((restored.values?.[7] as DataView).buffer,(restored.values?.[7] as DataView).byteOffset,(restored.values?.[7] as DataView).byteLength)]).toEqual([5,255]);
    const restoredSparse=restored.values?.[8] as unknown[];
    expect(restoredSparse.length).toBe(3);expect(0 in restoredSparse).toBe(false);expect(1 in restoredSparse).toBe(true);expect(restoredSparse[1]).toBeUndefined();
    expect(restored.map?.get('shared')).toBe(restored);
    expect(restored.map?.get('value')).toEqual(new Uint8Array([5,255]));
    expect(restored.set?.has(restored)).toBe(true);
    expect(Object.getPrototypeOf(restored.own)).toBe(Object.prototype);
    expect(Object.hasOwn(restored.own as object,'__proto__')).toBe(true);
    expect((restored.own as {__proto__:{safe:boolean}}).__proto__.safe).toBe(true);
  });

  it('rejects unknown node types, unsafe typed-array constructors and dangling graph refs',()=>{
    expect(()=>deserializeSnapshotValue({$id:0,$type:'Unknown'})).toThrow('IDB_SNAPSHOT_UNKNOWN_NODE_TYPE');
    expect(()=>deserializeSnapshotValue({$id:0,$type:'TypedArray',constructor:'Function',buffer:{$id:1,$type:'ArrayBuffer',bytes:''},byteOffset:0,length:0})).toThrow('IDB_SNAPSHOT_INVALID_VIEW');
    expect(()=>deserializeSnapshotValue({$id:0,$type:'TypedArray',constructor:'toString',buffer:{$id:1,$type:'ArrayBuffer',bytes:''},byteOffset:0,length:0})).toThrow('IDB_SNAPSHOT_INVALID_VIEW');
    expect(()=>deserializeSnapshotValue({$ref:9})).toThrow('IDB_SNAPSHOT_INVALID_REFERENCE');
    expect(()=>deserializeSnapshotValue({$id:-1,$type:'Object',entries:[]})).toThrow('IDB_SNAPSHOT_INVALID_NODE');
  });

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

  it('uses readonly transactions and aborts a catalog/open race without leaving a database',async()=>{
    await createDatabase('fas-export-inbox',{files:[{key:'one',value:{ok:true}}]});
    await removeDatabase('fas-export-inbox');
    const realDatabases=indexedDB.databases.bind(indexedDB),databases=vi.spyOn(indexedDB,'databases')
      .mockResolvedValue([{name:'fas-export-inbox',version:1}]);
    const open=vi.spyOn(indexedDB,'open');
    await expect(serializeIndexedDbSnapshot()).rejects.toThrow('IDB_SNAPSHOT_OPEN');
    expect(open.mock.calls.map(([name])=>name)).toEqual(['fas-export-inbox']);
    databases.mockRestore();
    expect((await realDatabases()).map(info=>info.name)).not.toContain('fas-export-inbox');

    await createDatabase('fas-export-inbox',{files:[{key:'one',value:{ok:true}}]});
    const transaction=vi.spyOn(IDBDatabase.prototype,'transaction');
    await serializeIndexedDbSnapshot();
    expect(transaction.mock.calls.every(([,mode])=>mode==='readonly')).toBe(true);
  });

  it('returns an empty, versioned snapshot without probing or creating absent databases',async()=>{
    const before=await indexedDB.databases(),open=vi.spyOn(indexedDB,'open');
    const snapshot=decode(await serializeIndexedDbSnapshot());
    expect(snapshot.databases).toEqual([]);
    expect(snapshot.manifest.databases).toEqual([]);
    expect(open).not.toHaveBeenCalled();
    expect(await indexedDB.databases()).toEqual(before);
  });

  it('prepares only a verified local backup with accurate database and row totals',async()=>{
    await createDatabase('fas-export-inbox',{files:[{key:'one',value:{ok:true}},{key:'two',value:{ok:true}}],meta:[{key:'ready',value:true}]});
    const backup=await prepareIndexedDbBackup({now:()=>new Date('2026-12-19T05:30:45.123Z')});
    const verified=await verifyIndexedDbSnapshot(backup.bytes);
    expect(backup).toMatchObject({databaseCount:1,recordCount:3,createdAt:'2026-12-19T05:30:45.123Z'});
    expect(verified.manifest.totalEncodedBytes).toBe(backup.bytes.byteLength);
    expect(indexedDbBackupFilename(backup.createdAt)).toBe('dowloaders-4.0-backup-20261219T053045Z.json');
    expect(()=>indexedDbBackupFilename('invalid')).toThrow('IDB_BACKUP_INVALID_DATE');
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

  it('preserves File bytes and metadata when File is available',async()=>{
    if(typeof File==='undefined')return;
    // fake-indexeddb normalizes stored File objects to Blob; exercise the exact
    // value encoder directly. Installed-browser IndexedDB File round-trip remains open.
    const file=new File([new Uint8Array([5,6,7])],'sample.bin',{type:'application/octet-stream',lastModified:1234});
    const encoded=await serializeSnapshotValue({file}) as {entries:[string,{$type:string;name:string;lastModified:number;bytes:string}][]};
    const node=encoded.entries[0]![1];
    expect(node).toMatchObject({$type:'File',name:'sample.bin',lastModified:1234});
    expect([...Uint8Array.from(atob(node.bytes),char=>char.charCodeAt(0))]).toEqual([5,6,7]);
  });

  it('preserves typed-array view bounds and distinguishes sparse holes from undefined',async()=>{
    const backing=new Uint8Array([0,1,2,3,4]).buffer;
    const sparse=new Array(2);sparse[1]=undefined;
    await createDatabase('fas-export-inbox',{files:[{key:'views',value:{view:new Uint16Array(backing,2,1),sparse}}]});
    const snapshot=decode(await serializeIndexedDbSnapshot());
    const root=snapshot.databases[0]!.stores[0]!.records[0]!.value as {$type:string;entries:[string,unknown][]};
    const value=new Map(root.entries),view=value.get('view') as {$type:string;constructor:string;byteOffset:number;length:number;buffer:{$type:string;bytes:string}};
    expect(view).toMatchObject({$type:'TypedArray',constructor:'Uint16Array',byteOffset:2,length:1});
    expect(view.buffer).toMatchObject({$type:'ArrayBuffer',bytes:expect.any(String)});
    const sparseNode=value.get('sparse') as {$type:string;entries:{$type?:string}[]};
    const slots=sparseNode.entries;
    expect(slots).toEqual([{$type:'ArrayHole'},{$type:'Undefined'}]);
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
    for(const store of db.stores as {name:string;keyPath:string|string[]|null;autoIncrement:boolean;indexes:unknown[];records:unknown[];sha256:string;count:number}[]){
      const {name,keyPath,autoIncrement,indexes,records}=store;
      const bytes=new TextEncoder().encode(JSON.stringify({definition:{name,keyPath,autoIncrement,indexes},records}));
      const hash=await crypto.subtle.digest('SHA-256',bytes);
      expect(store.sha256).toBe([...new Uint8Array(hash)].map(byte=>byte.toString(16).padStart(2,'0')).join(''));
      expect(store.count).toBe(store.records.length);
    }
    expect(snapshot.manifest.totalEncodedBytes).toBe(new TextEncoder().encode(JSON.stringify(snapshot)).byteLength);
    await expect(verifyIndexedDbSnapshot(new TextEncoder().encode(JSON.stringify(snapshot)))).resolves.toMatchObject({manifest:snapshot.manifest});
    const tampered=structuredClone(snapshot),value=tampered.databases[0]!.stores[0]!.records[0]!.value as {$type:string;entries:[string,unknown][]};
    (value.entries[0]![1] as number)+=1;
    await expect(verifyIndexedDbSnapshot(JSON.stringify(tampered))).rejects.toThrow('IDB_SNAPSHOT_CHECKSUM');
    const schemaTampered=structuredClone(snapshot);
    schemaTampered.databases[0]!.stores[0]!.autoIncrement=!schemaTampered.databases[0]!.stores[0]!.autoIncrement;
    schemaTampered.manifest.totalEncodedBytes=new TextEncoder().encode(JSON.stringify(schemaTampered)).byteLength;
    await expect(verifyIndexedDbSnapshot(JSON.stringify(schemaTampered))).rejects.toThrow('IDB_SNAPSHOT_CHECKSUM');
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
