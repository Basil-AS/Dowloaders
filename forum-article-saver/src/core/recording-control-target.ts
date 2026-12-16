/** Validate a supplied selection inside the serialized control operation.
 * Legacy callers without an ID retain their existing current-record semantics. */
export function assertRecordingTarget(value:{id:string}|null|undefined,expectedId?:string):void{
  if(expectedId!==undefined&&(!value||value.id!==expectedId))throw Error('RECORDING_CHANGED');
}
