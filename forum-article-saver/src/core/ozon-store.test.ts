// @vitest-environment node
import 'fake-indexeddb/auto';
import {describe,it,expect,vi} from 'vitest';
import {OzonStore} from './ozon-store';
import {claimOzonJob,claimable,ownsOzonClaim,leaseTime,type OzonListingJob} from './ozon-queue-model';
import type {OzonSession} from './ozon-session';
import type {OzonProduct} from './ozon';

const product=(sku:string):OzonProduct=>({
  sku,title:'Product '+sku,url:'https://ozon.ru/product/item-'+sku+'/',
  capturedAt:'2026-01-01',currency:'RUB',cardPrice:100,cardPriceLabel:'Card',price:120,
  originalPrice:null,available:true,rating:5,reviewCount:2,brand:null,
  description:null,composition:null,characteristics:[],seller:null,
});
const job:OzonListingJob={sessionId:'a',sku:'701',url:product('701').url,listingUrl:'https://ozon.ru/category/items-1/',listingType:'category',position:1,tabId:1};
const fixture=(n=1):OzonSession=>({
  id:'a',active:true,startedAt:'2026-01-01',stoppedAt:null,lastError:null,listingEnabled:true,
  products:Array.from({length:n},(_,i)=>product(String(n-i))),listingQueue:[job],
});

describe('Ozon durable storage',()=>{
  it('resumes an interrupted migration without losing row order or updating the legacy source',async()=>{
    const source=fixture(1000),legacy=vi.fn(async()=>source),name=crypto.randomUUID();
    const first=new OzonStore(legacy,name,()=>{throw Error('interrupted');});
    await expect(first.read()).rejects.toThrow('interrupted');
    await first.close();
    const checkpoints:number[]=[];
    const second=new OzonStore(legacy,name,n=>checkpoints.push(n));
    expect(await second.read()).toEqual(source);
    expect(checkpoints).toEqual([512,768]);
    expect(await second.product('17')).toEqual(product('17'));
    expect(await second.summary()).toMatchObject({productCount:1000,revision:0});
    await second.close();
    const reopened=new OzonStore(legacy,name);
    expect(await reopened.read()).toEqual(fixture(1000));
    expect(legacy).toHaveBeenCalledTimes(2);
    expect(source).toEqual(fixture(1000));
    await reopened.close();
  });
  it('rejects duplicate keys without exposing partial data and retries a corrected import',async()=>{
    const source=fixture(300);
    source.products.push(product('1'));
    const db=new OzonStore(async()=>source,crypto.randomUUID());
    await expect(db.read()).rejects.toThrow();
    source.products.pop();
    expect(await db.read()).toEqual(source);
    await db.close();
  });
  it('fences duplicate claims, recovers expired work, and commits the product with the dequeue',async()=>{
    const name=crypto.randomUUID(),source=fixture(),legacy=async()=>source;
    const a=new OzonStore(legacy,name),b=new OzonStore(legacy,name);
    const previous=(await a.read())!,stale=(await b.read())!;
    const first=claimOzonJob(job,0,'a',100);
    const running={...previous,listingQueue:[first]};
    await a.commit(previous,running);
    await expect(b.commit(stale,{...stale,listingQueue:[]})).rejects.toThrow('STALE');
    const recovered=(await b.read())!;
    const current=recovered.listingQueue![0]!;
    expect(claimable(current,0,101)).toBe(false);
    expect(ownsOzonClaim(current,first,1,101)).toBe(false);
    const second=claimOzonJob(current,0,'b',100+leaseTime);
    expect(second.lease?.attempts).toBe(2);
    expect(ownsOzonClaim(second,first,0,101+leaseTime)).toBe(false);
    const reassigned={...recovered,listingQueue:[second]};
    await b.commit(recovered,reassigned);
    await expect(a.commit(running,{...running,listingQueue:[]})).rejects.toThrow('STALE');
    const completed={...reassigned,products:[...reassigned.products,product('701')],listingQueue:[]};
    expect((await b.commit(reassigned,completed)).writes).toBe(2);
    expect(await a.read()).toEqual(completed);
    await a.close();await b.close();
  });
  it('aborts on quota failure and preserves the previous result and queue',async()=>{
    const db=new OzonStore(async()=>fixture(),crypto.randomUUID());
    const previous=(await db.read())!;
    const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementationOnce(()=>{throw new DOMException('Full','QuotaExceededError');});
    try{
      await expect(db.commit(previous,{...previous,products:[product('2')],listingQueue:[]})).rejects.toMatchObject({name:'QuotaExceededError'});
    }finally{spy.mockRestore();}
    await db.close();
    expect(await db.read()).toEqual(fixture());
    await db.close();
  });
  it('updates one product only and never resurrects legacy rows after an explicit clear',async()=>{
    const db=new OzonStore(async()=>fixture(500),crypto.randomUUID());
    const s=(await db.read())!,next={...s,products:s.products.map(p=>p.sku==='2'?{...p,price:200}:p)};
    expect((await db.commit(s,next)).writes).toBe(1);
    expect((await db.product('2'))?.price).toBe(200);
    await db.commit(next,null);
    await db.close();
    expect(await db.read()).toBeNull();
    expect(await db.product('2')).toBeUndefined();
    await db.close();
  });
});

it.each([100,1000,10000])('keeps single-product writes bounded at %i items',async n=>{
  const source=fixture(n),db=new OzonStore(async()=>source,crypto.randomUUID());
  const before=performance.now();
  const old=(await db.read())!;
  const migrated=performance.now();
  const next={...old,products:old.products.map((p,i)=>i===0?{...p,price:200}:p)};
  const result=await db.commit(old,next);
  const updated=performance.now();
  expect(result.writes).toBe(1);
  expect(result.summary?.productCount).toBe(n);
  await db.close();
  expect((await db.read())?.products).toEqual(next.products);
  await db.close();
  if(process.env.FAS_BENCH)console.log(JSON.stringify({n,legacyBytes:JSON.stringify(next).length,
    changedBytes:JSON.stringify(next.products[0]).length,signalBytes:JSON.stringify(result.summary).length,
    migrateAndReadMs:Math.round(migrated-before),updateMs:Math.round((updated-migrated)*10)/10}));
},30000);
