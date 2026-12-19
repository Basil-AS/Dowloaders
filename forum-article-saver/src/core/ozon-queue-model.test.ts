import {describe,expect,it} from 'vitest';
import {admitOzonCandidates,attachOzonSource,detachOzonSource,queueOzonEnrichment,sameOzonListingJob,type OzonListingJob} from './ozon-queue-model';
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

it('admits a large persistent backlog before catalog navigation and appends the next source',()=>{
  let queue:OzonListingJob[]=[];
  const first=Array.from({length:1200},(_,i)=>({...candidate(String(30000+i)),position:i+1}));
  for(let i=0;i<first.length;i+=256){
    const admitted=admitOzonCandidates({queue,candidates:first.slice(i,i+256),tabId:1,source,sessionId:'fixture',recorded:new Set(),failed:new Set(),limit:10000,batch:256});
    expect(admitted.acceptedSkus).toHaveLength(first.slice(i,i+256).length);queue=admitted.queue;
  }
  expect(queue).toHaveLength(1200);
  const old=queue[0]!;
  queue=attachOzonSource(JSON.parse(JSON.stringify(detachOzonSource(queue,1))),'https://www.ozon.ru/category/sample-1234/',7);
  expect(sameOzonListingJob(old,queue[0]!)).toBe(true);
  const more=admitOzonCandidates({queue,candidates:[candidate('30000'),candidate('50000')],tabId:7,source:'https://www.ozon.ru/category/sample-1234/',sessionId:'fixture',recorded:new Set(),failed:new Set(),limit:10000,batch:256});
  expect(more.queue).toHaveLength(1201);
  expect(more.queue[0]?.listingUrl).toBe(source);
  expect(more.queue.at(-1)?.listingUrl).toBe('https://www.ozon.ru/category/sample-1234/');
  expect(more.queue.every(j=>j.tabId===7)).toBe(true);
});

it('reuses the existing 10000-job array for acknowledgement-only batches',()=>{
  const queue=Array.from({length:10000},(_,i)=>({sessionId:'fixture',tabId:1,sku:String(30000+i),url:`https://www.ozon.ru/product/item-${30000+i}/`,listingType:'search' as const,listingUrl:source,position:i+1}));
  const result=admitOzonCandidates({queue,candidates:[candidate('30000')],tabId:1,source,sessionId:'fixture',recorded:new Set(),failed:new Set(),limit:10000,batch:256});
  expect(result.changed).toBe(false);
  expect(result.acceptedSkus).toEqual(['30000']);
  expect(result.queue).toBe(queue);
});

it('acknowledges the same SKU after another tab changes filters, and removes stale jobs but keeps explicit enrich',()=>{
  const initial=admit([],[candidate('200'),candidate('201')]).queue;
  const replay=admitOzonCandidates({queue:[...initial, {...initial[0]!,tabId:8}],candidates:[{...candidate('200'),url:'https://www.ozon.ru/product/new-slug-200/'}],tabId:8,source:'https://www.ozon.ru/search/?text=other',sessionId:'fixture',recorded:new Set(['200']),failed:new Set(),limit:5,batch:24});
  expect(replay.acceptedSkus).toEqual(['200']);expect(replay.queue.map(t=>t.sku)).toEqual(['201']);
  const enrich=admitOzonCandidates({queue:[{...initial[0]!,renderDetails:true}],candidates:[candidate('200')],tabId:8,source,sessionId:'fixture',recorded:new Set(['200']),failed:new Set(),limit:5,batch:24});
  expect(enrich.queue[0]?.renderDetails).toBe(true);
});
