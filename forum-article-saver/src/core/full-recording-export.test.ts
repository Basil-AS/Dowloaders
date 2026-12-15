import {expect,it} from 'vitest';
import {requireRecording} from './full-recording-export';
it('rejects missing and replaced recordings without selecting another snapshot',()=>{
  const value={id:'fixture',products:[]};
  expect(requireRecording(value,'fixture')).toBe(value);
  expect(()=>requireRecording(null,'fixture')).toThrow('RECORDING_STORAGE_EXPORT_CHANGED');
  expect(()=>requireRecording(value,'other')).toThrow('RECORDING_STORAGE_EXPORT_CHANGED');
});
