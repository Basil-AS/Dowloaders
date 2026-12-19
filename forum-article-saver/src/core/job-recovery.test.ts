import {describe,it,expect,vi} from 'vitest';
const mock=vi.hoisted(()=>{
  const register=()=>({addListener:vi.fn()});
  const alarms=new Map<string,unknown>();
  return {alarms:{get:vi.fn(async(name:string)=>alarms.get(name)),create:vi.fn(async(name:string,options:unknown)=>{alarms.set(name,options);}),clear:vi.fn(async(name:string)=>alarms.delete(name)),onAlarm:register()},
    runtime:{onStartup:register(),onInstalled:register()},log:vi.fn(async()=>{})};
});
vi.mock('wxt/browser',()=>({browser:mock}));
vi.mock('./diagnostics',()=>({logDiagnostic:mock.log}));
import {JOB_RECOVERY_ALARM,registerJobRecovery,notifyJobRecovery,needsJobRecovery} from './job-recovery';
describe('shared adaptive recovery clock',()=>{
  it('does not poll idle collections, arms once for active work, and clears on stop/pause',async()=>{
    let firstActive=false,secondActive=false,fail=false;
    const first=vi.fn(async()=>firstActive),second=vi.fn(async()=>{if(fail)throw Error('fixture');return secondActive;});
    registerJobRecovery('first',first);registerJobRecovery('second',second);
    await vi.waitFor(()=>{
      expect(mock.alarms.clear).toHaveBeenCalledWith('wb-recording-wake');
      expect(first).toHaveBeenCalledTimes(1);expect(second).toHaveBeenCalledTimes(1);
    });
    expect(mock.alarms.create).not.toHaveBeenCalled();
    expect(mock.alarms.onAlarm.addListener).toHaveBeenCalledTimes(1);
    const alarm=mock.alarms.onAlarm.addListener.mock.calls[0]![0];
    await alarm({name:'unrelated'});expect(first).toHaveBeenCalledTimes(1);
    firstActive=true;
    await notifyJobRecovery('first',{active:true,paused:false});
    expect(mock.alarms.create).toHaveBeenCalledWith(JOB_RECOVERY_ALARM,{periodInMinutes:1});
    const checks=first.mock.calls.length;
    await notifyJobRecovery('first',{active:true,paused:false});
    await notifyJobRecovery('unknown',{active:true,paused:false});
    expect(first).toHaveBeenCalledTimes(checks);
    secondActive=true;
    await notifyJobRecovery('second',{active:true,paused:false});
    expect(mock.alarms.create).toHaveBeenCalledTimes(1);
    firstActive=false;
    await notifyJobRecovery('first',{active:true,paused:true});
    expect(await mock.alarms.get(JOB_RECOVERY_ALARM)).toBeDefined();
    secondActive=false;
    await notifyJobRecovery('second',null);
    expect(await mock.alarms.get(JOB_RECOVERY_ALARM)).toBeUndefined();
    // A restart/storage failure cannot be interpreted as confirmed idle.
    fail=true;
    const startup=mock.runtime.onStartup.addListener.mock.calls[0]![0];
    await startup();
    expect(await mock.alarms.get(JOB_RECOVERY_ALARM)).toBeDefined();
    expect(mock.log).toHaveBeenCalled();
    fail=false;await alarm({name:JOB_RECOVERY_ALARM});
    expect(await mock.alarms.get(JOB_RECOVERY_ALARM)).toBeUndefined();
    // A failed alarm creation must not make identical durable activity
    // notifications a no-op, leaving an active queue without its watchdog.
    firstActive=true;
    mock.alarms.create.mockRejectedValueOnce(Error('alarm unavailable'));
    await notifyJobRecovery('first',{active:true,paused:false});
    expect(await mock.alarms.get(JOB_RECOVERY_ALARM)).toBeUndefined();
    await notifyJobRecovery('first',{active:true,paused:false});
    expect(await mock.alarms.get(JOB_RECOVERY_ALARM)).toBeDefined();
    firstActive=false;
    await notifyJobRecovery('first',null);
    expect(await mock.alarms.get(JOB_RECOVERY_ALARM)).toBeUndefined();
  });
  it('keeps stopped, paused and explicitly disabled listing work idle',()=>{
    expect(needsJobRecovery(null)).toBe(false);
    expect(needsJobRecovery({active:false,paused:false})).toBe(false);
    expect(needsJobRecovery({active:true,paused:true})).toBe(false);
    expect(needsJobRecovery({active:true,paused:false,listingEnabled:false})).toBe(false);
    expect(needsJobRecovery({active:true,paused:false})).toBe(true);
  });
});
