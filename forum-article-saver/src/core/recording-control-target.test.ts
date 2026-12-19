import {describe,it,expect} from 'vitest';
import {assertRecordingTarget} from './recording-control-target';

describe('recording control identity fence',()=>{
  it('accepts only the requested recording when an ID is supplied',()=>{
    expect(()=>assertRecordingTarget({id:'selected'},'selected')).not.toThrow();
    expect(()=>assertRecordingTarget({id:'replacement'},'selected')).toThrow('RECORDING_CHANGED');
    expect(()=>assertRecordingTarget(null,'selected')).toThrow('RECORDING_CHANGED');
    expect(()=>assertRecordingTarget(undefined,'selected')).toThrow('RECORDING_CHANGED');
  });
  it('preserves existing ID-less callers without treating a blank ID as absent',()=>{
    expect(()=>assertRecordingTarget(null)).not.toThrow();
    expect(()=>assertRecordingTarget({id:'fixture'})).not.toThrow();
    expect(()=>assertRecordingTarget({id:'fixture'},'')).toThrow('RECORDING_CHANGED');
  });
});
