import {serializeIndexedDbSnapshot,verifyIndexedDbSnapshot,SNAPSHOT_DEFAULT_MAX_BYTES} from './indexeddb-snapshot';

export type PreparedIndexedDbBackup={bytes:Uint8Array;databaseCount:number;recordCount:number;createdAt:string};

/** Prepare and verify a local backup before offering it to the user. */
export async function prepareIndexedDbBackup(options:{maxBytes?:number;now?:()=>Date}={}):Promise<PreparedIndexedDbBackup>{
  const maxBytes=options.maxBytes??SNAPSHOT_DEFAULT_MAX_BYTES;
  const bytes=await serializeIndexedDbSnapshot(options);
  const snapshot=await verifyIndexedDbSnapshot(bytes,maxBytes);
  return {
    bytes,
    databaseCount:snapshot.databases.length,
    recordCount:snapshot.databases.reduce((total,database)=>total+database.stores.reduce((subtotal,store)=>subtotal+store.count,0),0),
    createdAt:snapshot.manifest.createdAt,
  };
}

export function indexedDbBackupFilename(createdAt:string):string{
  const date=new Date(createdAt);
  if(Number.isNaN(date.getTime()))throw Error('IDB_BACKUP_INVALID_DATE');
  return `dowloaders-4.0-backup-${date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')}.json`;
}
