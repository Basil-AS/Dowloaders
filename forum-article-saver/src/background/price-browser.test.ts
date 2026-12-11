import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isPriceHelperTab } from '../core/price-helper-tabs';

const mocks=vi.hoisted(()=>({
  create:vi.fn(), get:vi.fn(), update:vi.fn(), remove:vi.fn(),
  contains:vi.fn(), getAll:vi.fn(), read:vi.fn(),
}));
vi.mock('wxt/browser',()=>({browser:{
  tabs:{create:mocks.create,get:mocks.get,update:mocks.update,remove:mocks.remove},
  permissions:{contains:mocks.contains}, windows:{getAll:mocks.getAll},
}}));
vi.mock('../core/pipeline',()=>({readWatchProductTab:mocks.read}));
vi.mock('../core/price-watch-reader',()=>({
  watchRouteMatches:()=>true,watchProductMatches:()=>true,hasWatchPrice:()=>true,
  restricted:()=>false,watchPriceFingerprint:()=> 'stable',
}));
import { renderWatchProduct } from './price-browser';

const url='https://www.ozon.ru/product/watch-123456/';
const blank=(status:string)=>({id:42,status,active:false,discarded:false,url:'about:blank'});
beforeEach(()=>{
  vi.useFakeTimers();
  mocks.create.mockResolvedValue({id:42,incognito:false});
  mocks.contains.mockResolvedValue(true);
  mocks.getAll.mockResolvedValue([{id:1,focused:true,incognito:false}]);
  mocks.update.mockResolvedValue({});
  mocks.remove.mockResolvedValue(undefined);
  mocks.read.mockResolvedValue({product:{sku:'123456',url,title:'Test',price:100,currency:'RUB'}});
});
afterEach(()=>{vi.useRealTimers();vi.resetAllMocks();});

it('waits for blank navigation before loading a product and always closes the helper',async()=>{
  mocks.get.mockResolvedValueOnce(blank('loading')).mockResolvedValueOnce(blank('complete'))
    .mockResolvedValue({id:42,status:'complete',active:false,discarded:false,url});
  mocks.update.mockImplementation(async()=>{
    expect(isPriceHelperTab(42)).toBe(true);
    expect(mocks.get).toHaveBeenCalledTimes(2);
    return {};
  });
  const result=renderWatchProduct(url,async()=>true);
  await vi.advanceTimersByTimeAsync(4000);
  expect(await result).toHaveProperty('product.price',100);
  expect(mocks.update).toHaveBeenCalledOnce();
  expect(mocks.remove).toHaveBeenCalledWith(42);
  expect(isPriceHelperTab(42)).toBe(false);
});

it('times out while blank is still loading without navigating and closes the helper',async()=>{
  mocks.get.mockResolvedValue(blank('loading'));
  const result=renderWatchProduct(url,async()=>true);
  await vi.advanceTimersByTimeAsync(5100);
  expect(await result).toEqual({error:'TIMEOUT'});
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.remove).toHaveBeenCalledWith(42);
  expect(isPriceHelperTab(42)).toBe(false);
});

it('honours cancellation while waiting for blank navigation',async()=>{
  mocks.get.mockResolvedValue(blank('loading'));
  let allowed=true;
  const result=renderWatchProduct(url,async()=>allowed);
  await vi.advanceTimersByTimeAsync(200);
  allowed=false;
  await vi.advanceTimersByTimeAsync(200);
  expect(await result).toEqual({error:'CANCELLED'});
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.remove).toHaveBeenCalledWith(42);
  expect(isPriceHelperTab(42)).toBe(false);
});

it.each([
  { ...blank('complete'), active:true },
  { ...blank('complete'), url:'https://example.com/' },
  { ...blank('complete'), discarded:true },
])('does not navigate a helper that is active, discarded, or has been navigated',async tab=>{
  mocks.get.mockResolvedValue(tab);
  const result=renderWatchProduct(url,async()=>true);
  await vi.advanceTimersByTimeAsync(200);
  expect(await result).toEqual({error:'TAB_UNAVAILABLE'});
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.remove).toHaveBeenCalledWith(42);
  expect(isPriceHelperTab(42)).toBe(false);
});
