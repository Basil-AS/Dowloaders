import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from './cache';
import { abortable, fetchRetry, getJSON, getText, parseRetryAfter, PausedError, RateLimitError, retryDelayMs, runPool } from './http';

const res = (status: number, headers: Record<string, string> = {}) => new Response(status === 200 ? 'ok' : '', { status, headers });

describe('fetchRetry: лимиты', () => {
  it('uses exponential retry ceilings with bounded jitter and validates inputs',()=>{
    expect(retryDelayMs(1,100,0)).toBe(50);
    expect(retryDelayMs(1,100,1)).toBe(150);
    expect(retryDelayMs(2,100,0)).toBe(100);
    expect(retryDelayMs(3,100,0)).toBe(200);
    expect(retryDelayMs(32,300_000,1)).toBe(30_000);
    expect(()=>retryDelayMs(0,100,0.5)).toThrow('Invalid retry delay');
    expect(()=>retryDelayMs(1,-1,0.5)).toThrow('Invalid retry delay');
  });
  it('bounds a stalled request attempt and clears its deadline', async()=>{
    vi.useFakeTimers();
    try{
      const f=vi.fn<typeof fetch>(()=>new Promise<Response>(()=>{}));
      const pending=fetchRetry(f,'u',{}, {tries:1,timeoutMs:25});
      const timed=expect(pending).rejects.toMatchObject({name:'TimeoutError'});
      await vi.advanceTimersByTimeAsync(25);
      await timed;
      expect(f).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    }finally{vi.useRealTimers();}
  });
  it('retries a timed-out safe read with a fresh per-attempt deadline',async()=>{
    const f=vi.fn<typeof fetch>().mockImplementationOnce(()=>new Promise<Response>(()=>{})).mockResolvedValueOnce(res(200));
    const response=await fetchRetry(f,'u',{}, {tries:2,timeoutMs:10,baseDelay:1});
    expect(response.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('keeps caller abort distinct from a request deadline and never retries writes', async()=>{
    const controller=new AbortController();
    const waiting=fetchRetry(vi.fn<typeof fetch>(()=>new Promise<Response>(()=>{})),'u',{signal:controller.signal},{tries:3,timeoutMs:1000});
    controller.abort(new DOMException('cancelled','AbortError'));
    await expect(waiting).rejects.toMatchObject({name:'AbortError'});
    const post=vi.fn<typeof fetch>(()=>new Promise<Response>(()=>{}));
    vi.useFakeTimers();
    try{
      const pending=fetchRetry(post,'u',{method:'POST'},{tries:3,timeoutMs:10});
      const timed=expect(pending).rejects.toMatchObject({name:'TimeoutError'});
      await vi.advanceTimersByTimeAsync(10);
      await timed;
      expect(post).toHaveBeenCalledOnce();
    }finally{vi.useRealTimers();}
  });
  it('honors FetchOpts.signal and combines it with RequestInit.signal',async()=>{
    const optionController=new AbortController();
    const fromOptions=vi.fn<typeof fetch>(()=>new Promise<Response>(()=>{}));
    const optionPending=fetchRetry(fromOptions,'u',{}, {tries:3,signal:optionController.signal});
    optionController.abort(new DOMException('cancelled through options','AbortError'));
    await expect(optionPending).rejects.toMatchObject({name:'AbortError',message:'cancelled through options'});
    expect(fromOptions).toHaveBeenCalledOnce();

    const initController=new AbortController(),secondOptionController=new AbortController();
    const fromEither=vi.fn<typeof fetch>(()=>new Promise<Response>(()=>{}));
    const combinedPending=fetchRetry(fromEither,'u',{signal:initController.signal},{tries:3,signal:secondOptionController.signal});
    secondOptionController.abort(new DOMException('cancelled through either signal','AbortError'));
    await expect(combinedPending).rejects.toMatchObject({name:'AbortError',message:'cancelled through either signal'});
    expect(fromEither).toHaveBeenCalledOnce();
  });
  it('rejects invalid request deadlines',async()=>{
    await expect(fetchRetry(fetch,'u',{}, {timeoutMs:0})).rejects.toThrow('Invalid request timeout');
    await expect(fetchRetry(fetch,'u',{}, {timeoutMs:300_001})).rejects.toThrow('Invalid request timeout');
    await expect(fetchRetry(fetch,'u',{}, {baseDelay:-1})).rejects.toThrow('Invalid retry base delay');
    await expect(fetchRetry(fetch,'u',{}, {baseDelay:300_001})).rejects.toThrow('Invalid retry base delay');
  });
  it('keeps the deadline active through response-body consumption',async()=>{
    vi.useFakeTimers();
    try{
      const body=new ReadableStream<Uint8Array>({start(){}});
      const f=vi.fn<typeof fetch>().mockResolvedValue(new Response(body));
      const pending=getText(f,'u','utf-8',{tries:1,timeoutMs:25});
      const timed=expect(pending).rejects.toMatchObject({name:'TimeoutError'});
      await vi.advanceTimersByTimeAsync(25);
      await timed;
      expect(f).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    }finally{vi.useRealTimers();}
  });
  it('retries safe GET when response body consumption fails',async()=>{
    const failed=new Response(new ReadableStream<Uint8Array>({start(controller){controller.error(new Error('body failed'));}}));
    const f=vi.fn<typeof fetch>().mockResolvedValueOnce(failed).mockResolvedValueOnce(new Response('recovered'));
    await expect(getText(f,'u','utf-8',{tries:2,baseDelay:1})).resolves.toBe('recovered');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('does not retry response-body reads after caller cancellation',async()=>{
    let startBody!:()=>void;
    const bodyStarted=new Promise<void>(resolve=>{startBody=resolve;});
    const controller=new AbortController(),stalled={ok:true,status:200,headers:new Headers(),json:()=>{startBody();return new Promise<unknown>(()=>{});}} as Response;
    const request=vi.fn<typeof fetch>().mockResolvedValue(stalled);
    const pending=getJSON(request,'u',{signal:controller.signal,tries:3,timeoutMs:60_000});
    await bodyStarted;
    controller.abort(new DOMException('cancelled','AbortError'));
    await expect(pending).rejects.toMatchObject({name:'AbortError'});
    expect(request).toHaveBeenCalledOnce();
  });
  it('429 не повторяется и несёт Retry-After', async () => {
    const f = vi.fn().mockResolvedValue(res(429, { 'retry-after': '30' }));
    const err = await fetchRetry(f as never, 'u', {}, { tries: 4, baseDelay: 1 }).catch(e => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.retryAfterMs).toBe(30_000);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('blockStatuses (403 на 4PDA) трактуется как ограничение', async () => {
    const f = vi.fn().mockResolvedValue(res(403));
    await expect(fetchRetry(f as never, 'u', {}, { blockStatuses: [403] })).rejects.toBeInstanceOf(RateLimitError);
    const g = vi.fn().mockResolvedValue(res(403));
    await expect(fetchRetry(g as never, 'u', {}, { tries: 2, baseDelay: 1 })).rejects.toThrow('HTTP 403');
  });
  it('5xx по-прежнему повторяется', async () => {
    const f = vi.fn().mockResolvedValueOnce(res(502)).mockResolvedValueOnce(res(200));
    expect((await fetchRetry(f as never, 'u', {}, { tries: 3, baseDelay: 1 })).status).toBe(200);
  });
  it('does not retry after an export is cancelled', async()=>{
    const controller=new AbortController();
    const f=vi.fn(async()=>{controller.abort();throw controller.signal.reason;});
    await expect(fetchRetry(f as never,'u',{signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('Retry-After: секунды и дата', () => {
    expect(parseRetryAfter('5')).toBe(5000);
    expect(parseRetryAfter('Wed, 21 Oct 2026 07:28:10 GMT', Date.parse('Wed, 21 Oct 2026 07:28:00 GMT'))).toBe(10_000);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter('мусор')).toBeNull();
  });
});

describe('runPool: остановка', () => {
  it('после ошибки-стопа новые элементы не берутся, запущенные доканчиваются, ошибка пробрасывается', async () => {
    const started: number[] = [];
    const pool = runPool(
      [1, 2, 3, 4, 5, 6, 7, 8],
      2,
      async x => {
        started.push(x);
        await new Promise(r => setTimeout(r, 5));
        if (x === 2) throw new RateLimitError(429);
        return x;
      },
      0,
      e => e instanceof RateLimitError,
    );
    await expect(pool).rejects.toBeInstanceOf(RateLimitError);
    expect(started.length).toBeLessThanOrEqual(4); // 1,2 в работе; максимум ещё по одному, пока шёл второй
    expect(started).not.toContain(8);
  });
  it('обычная ошибка не глотается и тоже останавливает', async () => {
    await expect(runPool([1, 2], 1, async () => { throw new Error('x'); })).rejects.toThrow('x');
  });
});

describe('TtlCache', () => {
  it('значения живут ограниченное время; deletePrefix', () => {
    let t = 0;
    const c = new TtlCache(1000, () => t);
    c.set('a:1', 1);
    c.set('a:2', 2);
    c.set('b:1', 3);
    expect(c.get('a:1')).toBe(1);
    c.deletePrefix('a:');
    expect(c.has('a:2')).toBe(false);
    expect(c.get('b:1')).toBe(3);
    t = 1500;
    expect(c.has('b:1')).toBe(false);
  });
  it('PausedError хранит прогресс', () => {
    const e = new PausedError('m', 3, 10, 123);
    expect([e.done, e.total, e.retryAt]).toEqual([3, 10, 123]);
  });
});

it('cancels a pending message wait without waiting for the background response',async()=>{
  const controller=new AbortController();let resolve!:(n:number)=>void;
  const waiting=abortable(new Promise<number>(r=>{resolve=r;}),controller.signal);
  controller.abort();
  await expect(waiting).rejects.toMatchObject({name:'AbortError'});
  resolve(1);
});

describe('HTTP cancellation and queue ownership', () => {
  it('passes server maintenance delay back to the caller without issuing another request', async () => {
    const response=new Response('maintenance',{status:503,headers:{'retry-after':'90'}});
    const cancel=vi.spyOn(response.body!, 'cancel');
    const f=vi.fn<typeof fetch>().mockResolvedValue(response);
    await expect(fetchRetry(f,'u',{}, {baseDelay:1})).rejects.toMatchObject({status:503,retryAfterMs:90000});
    expect(f).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledOnce();
  });
  it('never retries a write or an adapter abort', async () => {
    const f=vi.fn<typeof fetch>().mockResolvedValue(res(502));
    await expect(fetchRetry(f,'u',{method:'POST'},{baseDelay:1})).rejects.toThrow('HTTP 502');
    expect(f).toHaveBeenCalledTimes(1);
    const error=new DOMException('cancelled','AbortError');
    const g=vi.fn<typeof fetch>().mockRejectedValue(error);
    await expect(fetchRetry(g,'u',{}, {baseDelay:1})).rejects.toBe(error);
    expect(g).toHaveBeenCalledTimes(1);
  });
  it('does not continue the queue after an ordinary rejection in another worker', async () => {
    const started:number[]=[];
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const pool=runPool([1,2,3,4],2,async x=>{
      started.push(x);
      if(x===1)throw Error('failed');
      await gate;
    });
    await expect(pool).rejects.toThrow('failed');
    release();
    await new Promise(resolve=>setTimeout(resolve,0));
    expect(started).toEqual([1,2]);
  });
  it('does not schedule a pacing delay after the last item', async () => {
    vi.useFakeTimers();
    try {
      const pool=runPool([1],1,async x=>x,1000);
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(await pool).toEqual([1]);
    } finally {vi.useRealTimers();}
  });
});


describe('shared host request budget',()=>{
  it('limits concurrent body reads across tasks but leaves another host independent',async()=>{
    const gates:Array<()=>void>=[];
    const f=vi.fn<typeof fetch>(async url=>{
      if(String(url).includes('other.example'))return new Response('other');
      return new Response(new ReadableStream<Uint8Array>({start(controller){
        gates.push(()=>{controller.enqueue(new TextEncoder().encode('ok'));controller.close();});
      }}));
    });
    const jobs=Array.from({length:6},(_,i)=>getText(f,'https://shared.example/'+i));
    await vi.waitFor(()=>expect(gates).toHaveLength(4));
    expect(await getText(f,'https://other.example/')).toBe('other');
    gates.slice(0,4).forEach(release=>release());
    await vi.waitFor(()=>expect(gates).toHaveLength(6));
    gates.slice(4).forEach(release=>release());
    expect(await Promise.all(jobs)).toEqual(Array(6).fill('ok'));
  });
  it('rejects queued and new requests after a 429, and permits them after Retry-After',async()=>{
    vi.useFakeTimers();
    try{
      const gates:Array<(r:Response)=>void>=[];
      const f=vi.fn<typeof fetch>(()=>new Promise<Response>(resolve=>gates.push(resolve)));
      const jobs=Array.from({length:5},(_,i)=>fetchRetry(f,'https://limited.example/'+i,{}, {tries:1}));
      const outcomes=Promise.allSettled(jobs);
      await vi.advanceTimersByTimeAsync(0);
      expect(gates).toHaveLength(4);
      gates[0]!(res(429,{'retry-after':'10'}));
      await vi.advanceTimersByTimeAsync(0);
      await expect(fetchRetry(f,'https://limited.example/new')).rejects.toMatchObject({status:429,retryAfterMs:10000});
      expect(f).toHaveBeenCalledTimes(4);
      gates.slice(1).forEach(resolve=>resolve(res(200)));
      const result=await outcomes;
      expect(result[0]?.status).toBe('rejected');
      expect(result[4]?.status).toBe('rejected');
      await vi.advanceTimersByTimeAsync(10000);
      const next=fetchRetry(f,'https://limited.example/next');
      await vi.advanceTimersByTimeAsync(0);
      expect(gates).toHaveLength(5);
      gates[4]!(res(200));expect((await next).status).toBe(200);
    }finally{vi.useRealTimers();}
  });
  it('does not send an aborted request waiting for a host slot',async()=>{
    const gates:Array<(r:Response)=>void>=[];
    const f=vi.fn<typeof fetch>(()=>new Promise<Response>(resolve=>gates.push(resolve)));
    const running=Array.from({length:4},()=>fetchRetry(f,'https://busy.example/'));
    await vi.waitFor(()=>expect(gates).toHaveLength(4));
    const controller=new AbortController();
    const waiting=fetchRetry(f,'https://busy.example/queued',{}, {signal:controller.signal});
    controller.abort();
    await expect(waiting).rejects.toMatchObject({name:'AbortError'});
    gates.forEach(resolve=>resolve(res(200)));
    await Promise.all(running);
    expect(f).toHaveBeenCalledTimes(4);
  });
});
