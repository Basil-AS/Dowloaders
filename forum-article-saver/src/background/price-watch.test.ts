import { expect,it,vi } from 'vitest';
import type { Watch } from '../core/price-watch';

const mock = vi.hoisted(()=>{
  const data:Record<string,unknown> = {};
  const register=()=>({addListener:vi.fn()});
  return {
    data,alarms:{get:vi.fn(),create:vi.fn(),onAlarm:register()},
    runtime:{getURL:(p:string)=>'chrome-extension://test'+p,onMessage:register(),onStartup:register(),onInstalled:register()},
    notifications:{create:vi.fn()},permissions:{contains:vi.fn(async()=>true)},
    storage:{local:{
      getKeys:async()=>Object.keys(data),
      get:async(keys:string|string[])=>Object.fromEntries((typeof keys==='string'?[keys]:keys).map(k=>[k,structuredClone(data[k])])),
      set:async(values:Record<string,unknown>)=>Object.assign(data,structuredClone(values)),
      remove:async(k:string)=>{delete data[k];}
    }}
  };
});
vi.mock('wxt/browser',()=>({browser:mock}));
vi.mock('../core/wildberries-rendered',()=>({renderWbDocument:vi.fn()}));
vi.mock('./price-browser',()=>({renderWatchProduct:vi.fn()}));
vi.mock('../core/diagnostics',()=>({logDiagnostic:vi.fn(async()=>{})}));
import { renderWatchProduct } from './price-browser';
import { parseOzonProduct } from '../core/ozon';
import { DOMParser } from 'linkedom/worker';
import { installPriceWatch } from './price-watch';

it('restores a due watch, deduplicates simultaneous alarms and preserves history on restriction',async()=>{
  installPriceWatch();
  await vi.waitFor(()=>expect(mock.alarms.create).toHaveBeenCalled());
  const message=mock.runtime.onMessage.addListener.mock.calls[0]![0];
  const send=(msg:object)=>new Promise(resolve=>message({type:'price-watch',...msg},{url:mock.runtime.getURL('/popup.html')},resolve));
  const product={sku:'123',url:'https://www.ozon.ru/product/phone-123/',title:'Phone',price:1200,currency:'RUB',cardPrice:null,originalPrice:null};
  await send({action:'add',product});
  await send({action:'add',product});
  const id='ozon:123',key='priceWatch:'+id;
  const watch=()=>mock.data[key] as Watch;
  expect(watch().points).toHaveLength(1);
  await send({action:'notify',id,enabled:true});
  const tick=()=>mock.alarms.onAlarm.addListener.mock.calls[0]![0]({name:'price-watch'});
  let price=1150;
  const request=vi.mocked(renderWatchProduct);
  request.mockImplementation(async url=>{
    const d=new DOMParser().parseFromString('<html><body><script type="application/ld+json">'+JSON.stringify({'@type':'Product',sku:'123',name:'Phone',offers:{price,priceCurrency:'RUB'}})+'</script></body></html>','text/html') as unknown as Document;
    return {product:parseOzonProduct(d,new URL(url))!};
  });
  const network=vi.fn(async()=>{throw Error('anonymous fetch must not be used');});
  vi.stubGlobal('fetch',network);
  try {
    await Promise.all([tick(),tick()]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(watch().points.at(-1)?.price).toBe(1150);
    expect(watch().next-watch().checked).toBe(660*60_000);
    expect(mock.notifications.create).not.toHaveBeenCalled();
    await tick();
    expect(request).toHaveBeenCalledTimes(1);
    const originalPoints=structuredClone(watch().points);
    expect(await send({action:'default-interval',minutes:1})).toMatchObject({error:'Error: INVALID_INTERVAL'});
    expect(await send({action:'default-interval',minutes:30})).toEqual({ok:true});
    expect(watch().next-watch().checked).toBe(30*60_000);
    expect(mock.data.priceWatchIntervalMinutes).toBe(30);
    expect(await send({action:'item-interval',id,minutes:60})).toEqual({ok:true});
    expect(watch().next-watch().checked).toBe(60*60_000);
    await send({action:'default-interval',minutes:0});
    expect(watch().intervalMinutes).toBe(60);
    expect(watch().next-watch().checked).toBe(60*60_000);
    await send({action:'item-interval',id,minutes:null});
    expect(watch().next).toBe(0);
    await tick();
    expect(request).toHaveBeenCalledTimes(1);
    await send({action:'item-interval',id,minutes:30});
    expect(watch().next-watch().checked).toBe(30*60_000);
    await send({action:'default-interval',minutes:660});
    await send({action:'item-interval',id,minutes:null});
    expect(watch().next-watch().checked).toBe(660*60_000);
    expect(watch().points).toEqual(originalPoints);
    watch().next=0;
    await send({action:'snapshot',product});
    expect(watch().next-watch().checked).toBe(660*60_000);
    watch().next=0;
    price=1000;
    await mock.runtime.onStartup.addListener.mock.calls[0]![0]();
    expect(mock.notifications.create).toHaveBeenCalledTimes(1);
    watch().next=0;
    request.mockResolvedValueOnce({error:'HTTP 429',blocked:true});
    await tick();
    expect(watch().error).toBe('HTTP 429');
    const block=mock.data['priceBlock:Ozon'];
    await send({action:'default-interval',minutes:30});
    await send({action:'item-interval',id,minutes:60});
    expect(mock.data['priceBlock:Ozon']).toBe(block);
    expect(Number(block)-watch().checked).toBe(660*60_000);
    expect(watch().points.map(p=>p.price)).toEqual([1200,1150,1200,1000]);
    watch().next=0;
    await tick();
    expect(request).toHaveBeenCalledTimes(3);
    expect(network).not.toHaveBeenCalled();
    expect(await send({action:'check-now',id})).toMatchObject({error:expect.any(String)});
    await send({action:'remove',id});
    expect(watch()).toBeUndefined();
  } finally {vi.unstubAllGlobals();}
});
