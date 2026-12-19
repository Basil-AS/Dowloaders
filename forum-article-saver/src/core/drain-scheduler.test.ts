import { expect,it,vi } from 'vitest';
import { createDrainScheduler } from './drain-scheduler';
it('coalesces wakes while preserving a wake arriving at the end of a pass',async()=>{
  let release!:()=>void,entered!:()=>void;
  const started=new Promise<void>(r=>{entered=r;});
  let active=0,peak=0,calls=0;
  const drain=vi.fn(async()=>{
    active++;peak=Math.max(active,peak);
    if(++calls===1){entered();await new Promise<void>(r=>{release=r;});}
    active--;
  });
  const wake=createDrainScheduler(drain),first=wake();
  await started;
  const second=wake();expect(wake()).toBe(second);
  release();await first;await second;
  expect(drain).toHaveBeenCalledTimes(2);expect(peak).toBe(1);
  await wake();expect(drain).toHaveBeenCalledTimes(3);
});

it('allows a new pass after a failed drain',async()=>{
  const drain=vi.fn<()=>Promise<void>>().mockRejectedValueOnce(Error('failed')).mockResolvedValueOnce(undefined);
  const wake=createDrainScheduler(drain);
  await expect(wake()).rejects.toThrow('failed');
  await expect(wake()).resolves.toBeUndefined();expect(drain).toHaveBeenCalledTimes(2);
});

it('honors a queued wake after a failed pass without overlapping or silently swallowing the error',async()=>{
  let enter!:()=>void,release!:()=>void,active=0,peak=0,calls=0;
  const entered=new Promise<void>(r=>{enter=r;});
  const held=new Promise<void>(r=>{release=r;});
  const drain=vi.fn(async()=>{
    peak=Math.max(peak,++active);
    try{if(++calls===1){enter();await held;throw Error('first pass failed');}}
    finally{active--;}
  });
  const wake=createDrainScheduler(drain),first=wake();
  await entered;
  const next=wake(),checked=expect(first).rejects.toThrow('first pass failed');
  expect(next).toBe(first);
  release();await checked;
  expect(calls).toBe(2);expect(peak).toBe(1);expect(active).toBe(0);
  await wake();expect(calls).toBe(3);
});
