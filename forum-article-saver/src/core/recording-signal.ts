/** Compact extension-storage notification, never the canonical recording. */
export const recordingSignal=(key:string)=>'recordingV4:'+key;
export const isRecordingSignal=(key:string)=>key.startsWith('recordingV4:');
