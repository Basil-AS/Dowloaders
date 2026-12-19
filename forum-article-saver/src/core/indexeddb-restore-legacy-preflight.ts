import type {IndexedDbSnapshot} from './indexeddb-snapshot';
import {recordingKeys} from './recovery-model';
import {WATCH_INTERVAL_KEY,WATCH_PREFIX} from './price-watch';

export type RestoreLegacyStorage={
  get:(keys?:string[]|null)=>Promise<Record<string,unknown>>;
  getKeys?:()=>Promise<string[]>;
};

/** Fail closed when an archive would shadow un-migrated extension-local records. */
export async function assertNoLegacyStorageConflict(
  storage:RestoreLegacyStorage,
  _snapshot:IndexedDbSnapshot,
  destinationNames:readonly string[],
):Promise<void>{
  const destinations=new Set(destinationNames),keys=new Set<string>();
  if(destinations.has('fas-recordings-v4'))for(const key of recordingKeys())if(key!=='ozonSession')keys.add(key);
  if(destinations.has('fas-ozon-v4'))keys.add('ozonSession');
  if(destinations.has('fas-price-history-v4')){
    keys.add(WATCH_INTERVAL_KEY);
    let existing:string[];
    if(storage.getKeys)existing=await storage.getKeys();
    else existing=Object.keys(await storage.get(null));
    for(const key of existing)if(key.startsWith(WATCH_PREFIX))keys.add(key);
  }
  if(!keys.size)return;
  const values=await storage.get([...keys]);
  if([...keys].some(key=>Object.hasOwn(values,key)&&values[key]!==undefined&&values[key]!==null))
    throw Error('IDB_RESTORE_LEGACY_CONFLICT');
}
