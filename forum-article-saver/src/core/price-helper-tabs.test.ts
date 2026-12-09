import {it,expect,vi} from 'vitest';
import {runHelperTask,boundedRead,markPriceHelper,isPriceHelperTab,forgetPriceHelper} from './price-helper-tabs';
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
