import 'fake-indexeddb/auto';
import { expect,it,vi } from 'vitest';
import { renderWbDocument } from '../core/wildberries-rendered';
import { parseAliProduct } from '../core/aliexpress';
import { parseWbProduct } from '../core/wildberries';
import {createWatchRepository} from '../core/watch-storage';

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
vi.mock('./customs-rate', () => ({ getCbrRate: vi.fn(async () => null) }));
vi.mock('./price-browser',()=>({renderWatchProduct:vi.fn()}));
vi.mock('../core/diagnostics',()=>({logDiagnostic:vi.fn(async()=>{})}));
import { renderWatchProduct } from './price-browser';
import { parseOzonProduct } from '../core/ozon';
import { DOMParser } from 'linkedom/worker';
import { installPriceWatch } from './price-watch';

it('restores a due watch, deduplicates simultaneous alarms and preserves history on restriction',async()=>{
  const repo=createWatchRepository(crypto.randomUUID());await installPriceWatch(repo);
  await vi.waitFor(()=>expect(mock.alarms.create).toHaveBeenCalled());
  const message=mock.runtime.onMessage.addListener.mock.calls[0]![0];
  const send=(msg:object)=>new Promise(resolve=>message({type:'price-watch',...msg},{url:mock.runtime.getURL('/popup.html')},resolve));
  const product={sku:'123',url:'https://www.ozon.ru/product/phone-123/',title:'Phone',price:1200,currency:'RUB',cardPrice:null,originalPrice:null};
  await send({action:'add',product});
  await send({action:'add',product});
  const id='ozon:123';
  const watch=async()=>(await repo.read(id))!;
  const due=async()=>repo.update([{...(await repo.metadata(id))!,next:0}]);
  expect((await watch()).points).toHaveLength(1);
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
    expect((await watch()).points.at(-1)?.price).toBe(1150);
    expect((await watch()).next-(await watch()).checked).toBe(660*60_000);
    expect(mock.notifications.create).not.toHaveBeenCalled();
    await tick();
    expect(request).toHaveBeenCalledTimes(1);
    const originalPoints=structuredClone((await watch()).points);
    expect(await send({action:'default-interval',minutes:1})).toMatchObject({error:'Error: INVALID_INTERVAL'});
    expect(await send({action:'default-interval',minutes:30})).toEqual({ok:true});
    expect((await watch()).next-(await watch()).checked).toBe(30*60_000);
    expect(await repo.minutes()).toBe(30);
    expect(await send({action:'item-interval',id,minutes:60})).toEqual({ok:true});
    expect((await watch()).next-(await watch()).checked).toBe(60*60_000);
    await send({action:'default-interval',minutes:0});
    expect((await watch()).intervalMinutes).toBe(60);
    expect((await watch()).next-(await watch()).checked).toBe(60*60_000);
    await send({action:'item-interval',id,minutes:null});
    expect((await watch()).next).toBe(0);
    await tick();
    expect(request).toHaveBeenCalledTimes(1);
    await send({action:'item-interval',id,minutes:30});
    expect((await watch()).next-(await watch()).checked).toBe(30*60_000);
    await send({action:'default-interval',minutes:660});
    await send({action:'item-interval',id,minutes:null});
    expect((await watch()).next-(await watch()).checked).toBe(660*60_000);
    expect((await watch()).points).toEqual(originalPoints);
    await due();
    await send({action:'snapshot',product});
    expect((await watch()).next).toBe(0); // manual observation must not postpone a due automatic check
    await due();
    price=1000;
    await mock.runtime.onStartup.addListener.mock.calls[0]![0]();
    expect(mock.notifications.create).toHaveBeenCalledTimes(1);
    await due();
    request.mockResolvedValueOnce({error:'HTTP 429',blocked:true});
    await tick();
    expect((await watch()).error).toBe('HTTP 429');
    const block=mock.data['priceBlock:Ozon'];
    await send({action:'default-interval',minutes:30});
    await send({action:'item-interval',id,minutes:60});
    expect(mock.data['priceBlock:Ozon']).toBe(block);
    expect(Number(block)-(await watch()).checked).toBe(660*60_000);
    expect((await watch()).points.map(p=>p.price)).toEqual([1200,1150,1200,1000]);
    await due();
    await tick();
    expect(request).toHaveBeenCalledTimes(3);
    expect(network).not.toHaveBeenCalled();
    expect(await send({action:'check-now',id})).toMatchObject({error:expect.any(String)});
    await send({action:'remove',id});
    expect(await repo.read(id)).toBeUndefined();
  } finally {vi.unstubAllGlobals();await repo.close();}
});

it('keeps three due markets independent and merges user snapshots while a background check is held',async()=>{
 for(const k of Object.keys(mock.data))delete mock.data[k];
 vi.clearAllMocks();vi.mocked(renderWatchProduct).mockReset();vi.mocked(renderWbDocument).mockReset();
 const d=(html:string)=>new DOMParser().parseFromString('<html><body>'+html+'</body></html>','text/html') as unknown as Document;
 const ozurl='https://www.ozon.ru/product/watch-123456/',aliurl='https://aliexpress.ru/item/5550000000001.html?sku_id=5550000000002',wburl='https://www.wildberries.ru/catalog/500000101/detail.aspx';
 const oz=(price:number)=>parseOzonProduct(d('<script type="application/ld+json">'+JSON.stringify({'@type':'Product',sku:'123456',name:'Ozon',offers:{price,priceCurrency:'RUB'}})+'</script>'),new URL(ozurl))!;
 const ali=(price:number)=>parseAliProduct(d('<script id="__AER_DATA__" type="application/json">'+JSON.stringify({widgets:[{widgetId:'bx/GlowAsyncProductContextWidget/1',props:{id:'5550000000001',activeSkuId:'5550000000002',name:'Ali'}}]})+'</script><div class="HazeProductPrice_SnowPrice__container__x"><span class="HazeProductPrice_SnowPrice__mainM__x">'+price+' ₽</span></div>'),new URL(aliurl))!;
 const wb=(price:number)=>parseWbProduct(d('<div class="product-page" data-testid="500000101"><h2 class="productTitle--x">WB</h2><span data-testid="product-price-final">'+price+' ₽</span><span data-testid="cardId">500000101</span></div>'),new URL(wburl))!;
 const products=[oz(1000),ali(2000),wb(3000)];
 const repo=createWatchRepository(crypto.randomUUID());await installPriceWatch(repo);await vi.waitFor(()=>expect(mock.alarms.create).toHaveBeenCalled());
 const message=mock.runtime.onMessage.addListener.mock.calls.at(-1)![0];
 const send=(msg:object)=>new Promise(resolve=>message({type:'price-watch',...msg},{url:mock.runtime.getURL('/popup.html')},resolve));
 for(const product of products)expect(await send({action:'add',product})).toEqual({ok:true});
 const ids=['ozon:123456','ali:5550000000001:5550000000002','wb:500000101'];
 const get=async(i:number)=>(await repo.read(ids[i]!))!;
 let release!:()=>void,entered!:()=>void;
 const started=new Promise<void>(r=>{entered=r;});
 const held=new Promise<void>(r=>{release=r;});
 vi.mocked(renderWatchProduct).mockImplementation(async url=>{
   if(url===ozurl){entered();await held;return {product:oz(900)};}
   return {product:ali(1900)};
 });
 vi.mocked(renderWbDocument).mockResolvedValue({capture:{kind:'product',pageKey:wburl,catalog:null,products:[wb(2900)],sellers:[]}});
 const tick=()=>mock.alarms.onAlarm.addListener.mock.calls.at(-1)![0]({name:'price-watch'});
 const run=tick();
 await started;
 try{
   expect(await send({action:'snapshot',product:oz(950)})).toEqual({ok:true});
   expect(await send({action:'item-interval',id:ids[0],minutes:60})).toEqual({ok:true});
   expect((await get(0)).points.map(p=>p.price)).toEqual([1000,950]);
   expect((await get(0)).checkingAt).toBeDefined();
   await vi.waitFor(async()=>{expect((await get(1)).points.at(-1)?.price).toBe(1900);expect((await get(2)).points.at(-1)?.price).toBe(2900);});
 }finally{release();}
 await run;
 expect((await get(0)).points.map(p=>p.price)).toEqual([1000,950,900]);
 expect((await get(0)).intervalMinutes).toBe(60);
 expect((await get(0)).next-(await get(0)).checked).toBe(60*60000);
 expect((await get(1)).points.map(p=>p.price)).toEqual([2000,1900]);
 expect((await get(2)).points.map(p=>p.price)).toEqual([3000,2900]);
 await repo.update(await Promise.all(ids.map(async id=>({... (await repo.metadata(id))!,next:0}))));
 vi.mocked(renderWatchProduct).mockImplementation(async url=>url===ozurl?{error:'HTTP 429',blocked:true}:{product:ali(1800)});
 await tick();
 expect((await get(0)).points).toHaveLength(3);expect((await get(0)).error).toBe('HTTP 429');
 expect((await get(1)).points.at(-1)?.price).toBe(1800);
 expect((await get(2)).points).toHaveLength(3);
 expect(mock.data['priceBlock:AliExpress']).toBeUndefined();
 expect(mock.data['priceBlock:Wildberries']).toBeUndefined();
 await repo.close();
},15000);
