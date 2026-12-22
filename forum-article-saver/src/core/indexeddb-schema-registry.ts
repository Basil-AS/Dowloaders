import type {IndexedDbSnapshot, SnapshotStore} from './indexeddb-snapshot';

type StoreSchema=Pick<SnapshotStore,'name'|'keyPath'|'autoIncrement'|'indexes'>;
type DatabaseSchema={version:number;stores:StoreSchema[]};
const index=(name:string,keyPath:string|string[],unique=false,multiEntry=false)=>({name,keyPath,unique,multiEntry});
const store=(name:string,keyPath:string|string[]|null=null,indexes:StoreSchema['indexes']=[],autoIncrement=false):StoreSchema=>({name,keyPath,autoIncrement,indexes});

/** Exact schemas written by this application. Keep historical versions only while their migration path is supported. */
export const APP_INDEXEDDB_SCHEMAS:Readonly<Record<string,readonly DatabaseSchema[]>>={
  'fas-recordings-v4':[
    {version:1,stores:[store('headers'),store('rows',['namespace','collection','key'],[index('namespace','namespace')])]},
    {version:2,stores:[store('headers'),store('rows',['namespace','collection','key'],[index('namespace','namespace'),index('collectionOrder',['namespace','collection','order'])])]},
  ],
  'fas-ozon-v4':[
    {version:1,stores:[store('head'),store('products'),store('sellers'),store('listingQueue'),store('mobileCandidates')]},
    {version:2,stores:[store('head'),store('products',null,[index('recordingOrder','order',true)]),store('sellers',null,[index('recordingOrder','order',true)]),store('listingQueue',null,[index('recordingOrder','order',true)]),store('mobileCandidates',null,[index('recordingOrder','order',true)])]},
    {version:3,stores:[
      store('head'),
      store('products',null,[index('recordingOrder','order',true)]),
      store('sellers',null,[index('recordingOrder','order',true)]),
      store('listingQueue',null,[index('recordingOrder','order',true)]),
      store('listingQueueControl','sku',[index('queueLeaseExpiry',['state','expiresAt','order']),index('queueStateOrder',['state','order'],true)]),
      store('mobileCandidates',null,[index('recordingOrder','order',true)]),
    ]},
  ],
  'fas-price-history-v4':[{version:1,stores:[store('config'),store('heads','id',[index('next','meta.next')]),store('orders','id'),store('points',['id','seq'])]}],
  'fas-page-cache':[{version:1,stores:[store('pages','key'),store('meta','key',[index('scope','scope')]),store('usage')]}],
  'fas-export-inbox':[{version:1,stores:[store('files','id'),store('meta','id')]}],
};

const normalizePath=(path:string|string[]|null)=>Array.isArray(path)?path:[path];
function sameSchema(actual:readonly StoreSchema[],expected:readonly StoreSchema[]):boolean{
  if(actual.length!==expected.length)return false;
  const byName=new Map(actual.map(item=>[item.name,item]));
  return expected.every(want=>{
    const got=byName.get(want.name);
    if(!got||got.autoIncrement!==want.autoIncrement||JSON.stringify(normalizePath(got.keyPath))!==JSON.stringify(normalizePath(want.keyPath))||got.indexes.length!==want.indexes.length)return false;
    const indexes=new Map(got.indexes.map(item=>[item.name,item]));
    return want.indexes.every(expectedIndex=>{
      const actualIndex=indexes.get(expectedIndex.name);
      return !!actualIndex&&actualIndex.unique===expectedIndex.unique&&actualIndex.multiEntry===expectedIndex.multiEntry&&
        JSON.stringify(normalizePath(actualIndex.keyPath))===JSON.stringify(normalizePath(expectedIndex.keyPath));
    });
  });
}

/** Reject backups whose physical IndexedDB schema is not known to be safe for this application. */
export async function assertSupportedIndexedDbSnapshot(snapshot:IndexedDbSnapshot):Promise<void>{
  for(const database of snapshot.databases){
    const supported=APP_INDEXEDDB_SCHEMAS[database.name]?.find(schema=>schema.version===database.version);
    if(!supported||!sameSchema(database.stores,supported.stores))throw Error('IDB_SCHEMA_UNSUPPORTED');
  }
}
