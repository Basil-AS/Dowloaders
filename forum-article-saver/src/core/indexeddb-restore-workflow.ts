import type {WorkOverview} from './messages';
import {assertNoLegacyStorageConflict,type RestoreLegacyStorage} from './indexeddb-restore-legacy-preflight';
import {IndexedDbRestoreError,restoreIndexedDbSnapshot,type RestoreResult} from './indexeddb-restore';
import {assertSupportedIndexedDbSnapshot} from './indexeddb-schema-registry';
import {SNAPSHOT_DEFAULT_MAX_BYTES,verifyIndexedDbSnapshot} from './indexeddb-snapshot';

export type BackupDatabasePreview={name:string;version:number;recordCount:number};
export type BackupPreview={
  createdAt:string;
  databaseCount:number;
  recordCount:number;
  bytesLength:number;
  databases:BackupDatabasePreview[];
};

export type RestoreWorkflowDeps={
  storage:RestoreLegacyStorage;
  readActiveWork:()=>Promise<WorkOverview|null|undefined>;
  maxBytes?:number;
};

export type RestoreWorkflowResult=RestoreResult&{
  databaseCount:number;
  recordCount:number;
};

/** Detect any active background recording or tab export that could race with IndexedDB restore. */
export function hasActiveWriters(work:WorkOverview|null|undefined):boolean{
  if(!work)return false;
  if(work.marketplace.length>0)return true;
  if(work.tabs.some(tab=>tab.phase.kind==='run'))return true;
  if(Object.values(work.sessions).some(session=>!!session?.active))return true;
  if(work.fastCollections&&Object.values(work.fastCollections).some(col=>!!col?.active))return true;
  if(work.fullCollections&&Object.values(work.fullCollections).some(col=>!!col?.active))return true;
  return false;
}

/** Verify a backup archive and validate its schema against the application registry without touching IndexedDB. */
export async function inspectIndexedDbBackup(
  input:Uint8Array|string,
  options:{maxBytes?:number}={},
):Promise<BackupPreview>{
  const maxBytes=options.maxBytes??SNAPSHOT_DEFAULT_MAX_BYTES;
  const bytesLength=typeof input==='string'?new TextEncoder().encode(input).byteLength:input.byteLength;
  const snapshot=await verifyIndexedDbSnapshot(input,maxBytes);
  await assertSupportedIndexedDbSnapshot(snapshot);
  const databases:BackupDatabasePreview[]=snapshot.databases.map(db=>({
    name:db.name,
    version:db.version,
    recordCount:db.stores.reduce((sum,store)=>sum+store.count,0),
  }));
  return {
    createdAt:snapshot.manifest.createdAt,
    databaseCount:databases.length,
    recordCount:databases.reduce((sum,db)=>sum+db.recordCount,0),
    bytesLength,
    databases,
  };
}

/** Compose active-writer quiescence, schema validation, legacy preflight and fail-closed restore. */
export async function executeIndexedDbRestore(
  input:Uint8Array|string,
  deps:RestoreWorkflowDeps,
):Promise<RestoreWorkflowResult>{
  let work:WorkOverview|null|undefined;
  try{
    work=await deps.readActiveWork();
  }catch(error){
    throw new IndexedDbRestoreError('WORK_CHECK_FAILED',null,[],null,error);
  }
  if(hasActiveWriters(work)){
    throw new IndexedDbRestoreError('ACTIVE_WRITERS',null,[]);
  }
  const preview=await inspectIndexedDbBackup(input,{maxBytes:deps.maxBytes});
  const result=await restoreIndexedDbSnapshot(input,{
    maxBytes:deps.maxBytes,
    assertLegacySourcesSafe:(snapshot,destinations)=>assertNoLegacyStorageConflict(deps.storage,snapshot,destinations),
  });
  return {
    ...result,
    databaseCount:preview.databaseCount,
    recordCount:preview.recordCount,
  };
}

/** Human-readable localized error description for backup inspection and restore failures. */
export function describeRestoreError(error:unknown,ru:boolean):string{
  const l=(r:string,e:string)=>ru?r:e;
  const code=error instanceof IndexedDbRestoreError
    ?error.code
    :error instanceof Error?error.message:'';
  switch(code){
    case 'ACTIVE_WRITERS':
      return l('Остановите активный сбор и экспорт перед восстановлением данных.','Stop active recordings and exports before restoring data.');
    case 'WORK_CHECK_FAILED':
      return l('Не удалось проверить активные задачи. Данные не изменены.','Could not verify active tasks. No data was changed.');
    case 'LEGACY_CONFLICT':
      return l('Обнаружены неперенесённые данные старой версии. Завершите миграцию или очистите старые записи перед восстановлением.','Unmigrated legacy records were detected. Complete migration or clear legacy records before restoring.');
    case 'DESTINATION_NOT_EMPTY':
      return l('В локальной базе уже есть другие данные. Сначала очистите локальные данные в разделе «Восстановление и сброс».','Local databases already contain different data. Clear local data in Recovery and reset first.');
    case 'SCHEMA_MISMATCH':
    case 'IDB_SCHEMA_UNSUPPORTED':
    case 'IDB_SNAPSHOT_UNSUPPORTED_SCHEMA':
    case 'IDB_SNAPSHOT_UNSUPPORTED_DB':
      return l('Схема резервной копии несовместима с этой версией расширения. Данные не изменены.','Backup schema is incompatible with this extension version. No data was changed.');
    case 'QUOTA_EXCEEDED':
      return l('Недостаточно места в хранилище браузера. Освободите место и повторите попытку.','Browser storage quota exceeded. Free up space and retry.');
    case 'OPEN_BLOCKED':
      return l('База данных занята другой вкладкой расширения. Закройте остальные страницы расширения и повторите.','Database is blocked by another extension tab. Close other extension pages and retry.');
    case 'POST_VERIFY':
      return l('Проверка после записи не пройдена. Перезагрузите страницу настроек и проверьте данные.','Post-write verification failed. Reload settings and check your data.');
    default:
      if(code.startsWith('IDB_SNAPSHOT_'))
        return l('Файл резервной копии повреждён или не прошёл проверку контрольной суммы SHA-256.','Backup file is corrupted or failed SHA-256 verification.');
      return l('Не удалось восстановить резервную копию. Проверьте файл и повторите попытку.','Could not restore backup. Check the file and try again.');
  }
}
