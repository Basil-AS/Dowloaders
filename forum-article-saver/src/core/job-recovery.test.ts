import {describe,it,expect,vi} from 'vitest';
const mock=vi.hoisted(()=>{
  const register=()=>({addListener:vi.fn()});
  return {alarms:{get:vi.fn(async()=>undefined),create:vi.fn(async()=>{}),clear:vi.fn(async()=>true),onAlarm:register()},
    runtime:{onStartup:register(),onInstalled:register()},log:vi.fn(async()=>{})};
});
vi.mock('wxt/browser',()=>({browser:mock}));
vi.mock('./diagnostics',()=>({logDiagnostic:mock.log}));
import {JOB_RECOVERY_ALARM,registerJobRecovery} from './job-recovery';
describe('shared recovery clock',()=>{
  it('creates one clock and isolates individual queue failures',async()=>{
    const first=vi.fn(async()=>{}),second=vi.fn(async()=>{throw Error('fixture');});
    registerJobRecovery(first);registerJobRecovery(second);
    await vi.waitFor(()=>{
      expect(mock.alarms.create).toHaveBeenCalledTimes(1);
      expect(mock.alarms.clear).toHaveBeenCalledWith('wb-recording-wake');
      expect(first).toHaveBeenCalledTimes(1);expect(second).toHaveBeenCalledTimes(1);
    });
    expect(mock.alarms.create).toHaveBeenCalledWith(JOB_RECOVERY_ALARM,{periodInMinutes:1});
    expect(mock.alarms.onAlarm.addListener).toHaveBeenCalledTimes(1);
    const alarm=mock.alarms.onAlarm.addListener.mock.calls[0]![0];
    await alarm({name:'unrelated'});expect(first).toHaveBeenCalledTimes(1);
    await alarm({name:JOB_RECOVERY_ALARM});
    expect(first).toHaveBeenCalledTimes(2);expect(second).toHaveBeenCalledTimes(2);
    expect(mock.log).toHaveBeenCalled();
  });
});
