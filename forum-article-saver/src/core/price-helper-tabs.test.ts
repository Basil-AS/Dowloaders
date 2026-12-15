import {it,expect,vi} from 'vitest';
import {runHelperTask,boundedRead,markPriceHelper,isPriceHelperTab,forgetPriceHelper,waitForBlankHelper} from './price-helper-tabs';
it('serializes helper navigation for all callers and releases the lane after a failure',async()=>{
 const order:string[]=[];let release!:()=>void;
 const first=runHelperTask(async()=>{order.push('ozon');await new Promise<void>(r=>{release=r;});throw Error('offline');});
 const second=runHelperTask(async()=>{order.push('ali');return 2;});
 const third=runHelperTask(async()=>{order.push('wb');return 3;});
 await Promise.resolve();expect(order).toEqual(['ozon']);release();
 await expect(first).rejects.toThrow('offline');expect(await second).toBe(2);expect(await third).toBe(3);expect(order).toEqual(['ozon','ali','wb']);
 markPriceHelper(42);expect(isPriceHelperTab(42)).toBe(true);forgetPriceHelper(42);expect(isPriceHelperTab(42)).toBe(false);
});
it('bounds a lost content-script response',async()=>{
 vi.useFakeTimers();try{const p=boundedRead(new Promise(()=>{}),100);const assertion=expect(p).rejects.toThrow('TIMEOUT');await vi.advanceTimersByTimeAsync(100);await assertion;}finally{vi.useRealTimers();}
});

it('waits for the initial blank load and rechecks cancellation before navigation',async()=>{
 vi.useFakeTimers();try{
  const get=vi.fn().mockResolvedValueOnce({url:'about:blank',status:'loading'})
    .mockResolvedValue({url:'about:blank',status:'complete'});
  const allowed=vi.fn().mockResolvedValue(true);
  const ready=waitForBlankHelper(get,allowed);
  await vi.advanceTimersByTimeAsync(100);
  expect(await ready).toBeNull();expect(get).toHaveBeenCalledTimes(2);
  const cancelled=vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
  expect(await waitForBlankHelper(get,cancelled)).toBe('CANCELLED');
 }finally{vi.useRealTimers();}
});
it.each([
 {active:true,status:'complete',url:'about:blank'},
 {discarded:true,status:'complete',url:'about:blank'},
 {status:'complete',url:'https://example.com/'},
 {status:'complete',url:'about:blank',pendingUrl:'https://example.com/'},
])('rejects a helper no longer safe to navigate',async tab=>{
 expect(await waitForBlankHelper(async()=>tab,async()=>true)).toBe('TAB_UNAVAILABLE');
});
it('bounds initial blank loading without issuing a product navigation',async()=>{
 vi.useFakeTimers();try{
  const pending=waitForBlankHelper(async()=>({status:'loading',url:'about:blank'}),async()=>true,300);
  await vi.advanceTimersByTimeAsync(300);
  expect(await pending).toBe('TIMEOUT');
 }finally{vi.useRealTimers();}
});
