import {afterEach,describe,expect,it,vi} from 'vitest';
import {AsyncSlots,drainBoundedQueue,PacedStartGate,withMarketRequest} from './marketplace-queue';
const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {promise,resolve};};
afterEach(()=>vi.useRealTimers());
describe('marketplace executor',()=>{
  it.each([100,1000,10000])('processes %i unique synthetic tasks without exceeding four workers',async count=>{
    let next=0,active=0,peak=0;const done=new Set<number>();
    await drainBoundedQueue({limit:()=>4,allowed:()=>true,next:async()=>next<count?next++:undefined,work:async item=>{
      active++;peak=Math.max(peak,active);await Promise.resolve();
      expect(done.has(item)).toBe(false);done.add(item);active--;
    }});
    expect(done.size).toBe(count);expect(peak).toBeLessThanOrEqual(4);
  });
  it('overlaps workers and joins already-started work when admission stops',async()=>{
    const held=deferred(),started=deferred();let count=0,active=0,peak=0,allowed=true;
    const run=drainBoundedQueue({limit:()=>2,allowed:()=>allowed,next:async()=>count++,work:async()=>{
      active++;peak=Math.max(peak,active);if(active===2)started.resolve();await held.promise;active--;
    }});
    await started.promise;allowed=false;held.resolve();await run;
    expect(count).toBe(2);expect(peak).toBe(2);expect(active).toBe(0);
  });
  it('spaces starts globally and cancels queued starts after a restriction',async()=>{
    vi.useFakeTimers();vi.setSystemTime(0);
    const gate=new PacedStartGate(),held=deferred(),starts:number[]=[];let allowed=true;
    const a=gate.start(1800,async()=>allowed,async()=>{starts.push(Date.now());await held.promise;return 'a';});
    const b=gate.start(1800,async()=>allowed,async()=>{starts.push(Date.now());return 'b';});
    const c=gate.start(1800,async()=>allowed,async()=>{starts.push(Date.now());return 'c';});
    await vi.advanceTimersByTimeAsync(1800);expect(starts).toEqual([0,1800]);expect(await b).toBe('b');
    allowed=false;await vi.advanceTimersByTimeAsync(1800);expect(await c).toBeUndefined();expect(starts).toHaveLength(2);
    held.resolve();expect(await a).toBe('a');
  });
  it('keeps monitoring exclusive on its provider and independent of another provider',async()=>{
    const a=deferred(),b=deferred(),events:string[]=[];
    const first=withMarketRequest('fixture-ozon',false,async()=>{events.push('listing');await a.promise;});
    const monitor=withMarketRequest('fixture-ozon',true,async()=>{events.push('monitor');await b.promise;});
    const later=withMarketRequest('fixture-ozon',false,async()=>{events.push('later');});
    await withMarketRequest('fixture-ali',true,async()=>{events.push('other');});
    expect(events).toEqual(['listing','other']);a.resolve();await first;await Promise.resolve();expect(events).toEqual(['listing','other','monitor']);
    b.resolve();await Promise.all([monitor,later]);expect(events).toEqual(['listing','other','monitor','later']);
  });
  it('shares a fixed helper-tab budget fairly',async()=>{
    const slots=new AsyncSlots(2),held=deferred();let active=0,peak=0,started=0;
    const tasks=Array.from({length:8},()=>slots.run(async()=>{started++;peak=Math.max(peak,++active);await held.promise;active--;}));
    await Promise.resolve();expect(started).toBe(2);held.resolve();await Promise.all(tasks);expect(started).toBe(8);expect(peak).toBe(2);
  });
});
