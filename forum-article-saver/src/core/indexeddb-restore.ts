import {restoreIndexedDbSnapshotCore,type RestoreCoreOptions,type RestoreResult} from './indexeddb-restore-core';
import {assertSupportedIndexedDbSnapshot} from './indexeddb-schema-registry';

export {IndexedDbRestoreError} from './indexeddb-restore-core';
export type {RestoreFailureStatus,RestoreResult} from './indexeddb-restore-core';
export type RestoreOptions=Omit<RestoreCoreOptions,'assertSchemaSupported'>;

/** Public restore entry point: archive schema support is always enforced by the application registry. */
export function restoreIndexedDbSnapshot(input:Uint8Array|string,options:RestoreOptions):Promise<RestoreResult>{
  return restoreIndexedDbSnapshotCore(input,{...options,assertSchemaSupported:assertSupportedIndexedDbSnapshot});
}
