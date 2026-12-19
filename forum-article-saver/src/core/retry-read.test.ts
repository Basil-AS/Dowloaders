import {describe,it,expect,vi} from 'vitest';
import {retryReadOnce} from './retry-read';
describe('bounded document read recovery',()=>{
  it('retries exactly once, using the next provider-paced read',async()=>{
    const read=vi.fn<()=>Promise<{error?:string;capture?:object}>>().mockResolvedValueOnce({error:'DETAILS_MISSING'}).mockResolvedValueOnce({capture:{}});
    const note=vi.fn();
    expect(await retryReadOnce(read,async()=>true,note)).toEqual({capture:{}});
    expect(read).toHaveBeenCalledTimes(2);expect(note).toHaveBeenCalledTimes(1);
  });
  it.each([{error:'VERIFICATION',blocked:true},{error:'PERMISSION'},{error:'IDENTITY_MISMATCH'},{error:'CANCELLED'},{error:'MARKETPLACE_COOLDOWN',blocked:true},{error:'PARTIAL',capture:{}}])('does not retry a non-transient result %j',async(first)=>{
    const read=vi.fn(async()=>first);expect(await retryReadOnce(read,async()=>true)).toBe(first);expect(read).toHaveBeenCalledTimes(1);
  });
  it('does not continue a stopped recording or exceed the retry budget',async()=>{
    const read=vi.fn(async()=>({error:'TIMEOUT'}));
    await retryReadOnce(read,async()=>false);expect(read).toHaveBeenCalledTimes(1);
    read.mockClear();await retryReadOnce(read,async()=>true);expect(read).toHaveBeenCalledTimes(2);
  });
});
