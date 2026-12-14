import {describe,expect,it} from 'vitest';
import {admitOzonCandidates,attachOzonSource,detachOzonSource,queueOzonEnrichment,type OzonListingJob} from './ozon-queue-model';
const source='https://www.ozon.ru/search/?text=fixture';
const candidate=(sku:string)=>({sku,url:'https://www.ozon.ru/product/item-'+sku+'/?tracking=remove',position:1});
const admit=(queue:OzonListingJob[],candidates:ReturnType<typeof candidate>[],tabId=1)=>admitOzonCandidates({queue,candidates,tabId,source,sessionId:'fixture',recorded:new Set(['100']),failed:new Set(['101']),limit:2,batch:24});
describe('durable Ozon queue',()=>{
  it('acknowledges duplicates and terminal rows even at capacity',()=>{
    const first=admit([],[candidate('200'),candidate('201')]);expect(first.queue).toHaveLength(2);
    const full=admit(first.queue,[candidate('202'),candidate('200'),candidate('100'),candidate('101')]);
    expect(full.acceptedSkus).toEqual(['200','100','101']);expect(full.changed).toBe(false);
    expect(full.queue[0]?.url).toBe('https://www.ozon.ru/product/item-200/');
  });
  it('retains accepted work across serialization and attaches only compatible listings',()=>{
    const first=admit([],[candidate('200'),candidate('201')]);
    const stored=JSON.parse(JSON.stringify(detachOzonSource(first.queue,1))) as OzonListingJob[];
    expect(stored.every(j=>j.tabId===-1)).toBe(true);
    expect(attachOzonSource(stored,'https://ozon.ru/search/?text=other',7)).toEqual(stored);
    const advanced=attachOzonSource(stored,'https://www.ozon.ru/search/?text=other&page=2',7);
    expect(advanced.map(j=>j.tabId)).toEqual([7,7]);
    expect(advanced.every(j=>j.listingUrl===source)).toBe(true);
    expect(attachOzonSource(stored,source,7).map(j=>j.tabId)).toEqual([7,7]);
    expect(admit(stored,[candidate('200')],9).queue[0]?.tabId).toBe(9);
  });
  it('rejects cross-origin, credential-bearing and mismatched SKU URLs',()=>{
    const bad=[{...candidate('200'),url:'https://ozon.ru/product/item-200/'},{...candidate('201'),url:'https://user@www.ozon.ru/product/item-201/'},{...candidate('202'),url:'https://www.ozon.ru/product/item-203/'}];
    expect(admit([],bad).acceptedSkus).toEqual([]);
  });
});

it('queues explicit enrichment from the saved source without rescanning or losing other listings',()=>{
  const deferred={sku:'200',url:'https://www.ozon.ru/product/item-200/',detailsStatus:'deferred',captureSource:{kind:'listing',listingType:'search',listingUrl:source,position:9,observedAt:'2025-01-01',sessionId:'fixture'}} as const;
  const products=[deferred,{...deferred,sku:'201',url:'https://www.ozon.ru/product/item-201/',detailsStatus:'observed'}] as unknown as import('./ozon').OzonProduct[];
  const result=queueOzonEnrichment([],products,'fixture','https://www.ozon.ru/category/sample-1234/',7,100);
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({sku:'200',listingUrl:source,position:9,tabId:7,renderDetails:true});
  expect(queueOzonEnrichment(result,products,'fixture',source,7,100)).toEqual(result);
});
