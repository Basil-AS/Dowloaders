import {describe,expect,it,vi} from 'vitest';
import {assertNoLegacyStorageConflict,type RestoreLegacyStorage} from './indexeddb-restore-legacy-preflight';
import type {IndexedDbSnapshot} from './indexeddb-snapshot';

const snapshot={} as IndexedDbSnapshot;
function storage(values:Record<string,unknown>,keys?:string[]):RestoreLegacyStorage{
  return {get:vi.fn(async(requested?:string[]|null)=>requested===null?values:Object.fromEntries((requested??[]).filter(key=>Object.hasOwn(values,key)).map(key=>[key,values[key]]))),
    ...(keys?{getKeys:vi.fn(async()=>keys)}:{})};
}

describe('restore legacy-storage preflight',()=>{
  it('does not inspect unrelated data when every destination is already present and identical',async()=>{
    const local=storage({'ozonSession':{id:'legacy'}});
    await expect(assertNoLegacyStorageConflict(local,snapshot,[])).resolves.toBeUndefined();
    expect(local.get).not.toHaveBeenCalled();
  });
  it('checks recordings only when the recordings database will be written',async()=>{
    const local=storage({ozonSession:{id:'legacy'}});
    await expect(assertNoLegacyStorageConflict(local,snapshot,['fas-recordings-v4'])).resolves.toBeUndefined();
    expect(local.get).toHaveBeenCalledWith(expect.arrayContaining(['wbSession','aliSession','fastListing:ozon']));
    await expect(assertNoLegacyStorageConflict(local,snapshot,['fas-ozon-v4'])).rejects.toThrow('IDB_RESTORE_LEGACY_CONFLICT');
  });
  it('discovers and checks old price watch data by key without blocking on unrelated secrets',async()=>{
    const local=storage({'ghToken':'do-not-read-as-conflict','priceWatch:ozon:1':{id:'ozon:1'},priceWatchIntervalMinutes:660},
      ['ghToken','priceWatch:ozon:1','priceWatchIntervalMinutes']);
    await expect(assertNoLegacyStorageConflict(local,snapshot,['fas-price-history-v4'])).rejects.toThrow('IDB_RESTORE_LEGACY_CONFLICT');
    expect(local.get).toHaveBeenCalledWith(expect.arrayContaining(['priceWatch:ozon:1','priceWatchIntervalMinutes']));
    expect(local.get).not.toHaveBeenCalledWith(null);
  });
  it('blocks malformed-but-present legacy values instead of overwriting them',async()=>{
    const local=storage({'wbSession':false});
    await expect(assertNoLegacyStorageConflict(local,snapshot,['fas-recordings-v4'])).rejects.toThrow('IDB_RESTORE_LEGACY_CONFLICT');
  });
});
