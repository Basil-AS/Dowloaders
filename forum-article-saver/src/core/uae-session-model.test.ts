import {describe,it,expect} from 'vitest';
import {changeUaeListing,mergeUaeCandidates,completeUaeTask,uaeSourceCompatible,sameUaeGeneration,type UaeSession} from './uae-session-model';
import type {UaeProduct} from './uae-marketplaces';
const listing=(url:string,name='Laptop'):UaeProduct=>({sku:null,name,url,price:2000,currency:'AED',originalPrice:null,availability:null,brand:null,description:null,image:null,rating:null,reviewCount:null,specifications:{},source:'listing'});
const base=(over:Partial<UaeSession>={}):UaeSession=>({id:'s',market:'noon',active:true,paused:false,startedAt:'2026-01-01T00:00:00Z',stoppedAt:null,sourceTabId:1,sourceUrl:'https://www.noon.com/uae-en/electronics-and-mobiles/laptops/',products:[],tasks:[],nextRequestAt:0,consecutiveFailures:0,lastError:null,...over});
describe('UAE listing collection model',()=>{
  it('deduplicates candidates by canonical product URL and stores a bounded listing record',()=>{
    const s=base(),candidate=listing('https://www.noon.com/uae-en/p/laptop/?utm_source=x');
    const first=mergeUaeCandidates(s,[candidate,candidate],'https://www.noon.com/uae-en/electronics-and-mobiles/laptops/');
    expect(first.accepted).toHaveLength(1);expect(first.session.tasks).toHaveLength(1);expect(first.session.products[0]).toMatchObject({url:'https://www.noon.com/uae-en/p/laptop/',sourceUrl:'https://www.noon.com/uae-en/electronics-and-mobiles/laptops/'});
    expect(mergeUaeCandidates(first.session,[candidate],'https://www.noon.com/uae-en/electronics-and-mobiles/laptops/').accepted).toHaveLength(1);
  });
  it('rejects candidates from another provider, product pages, and off-site links',()=>{
    const c=mergeUaeCandidates(base(),[listing('https://uae.sharafdg.com/product/laptop/'),listing('https://www.noon.com/uae-en/p/laptop/')],'https://www.noon.com/uae-en/p/laptop/');
    expect(c.accepted).toEqual([]);
  });
  it('marks a task done only when the returned product URL matches and retains richer fields',()=>{
    const candidate=listing('https://www.noon.com/uae-en/p/laptop/'),queued=mergeUaeCandidates(base(),[candidate],'https://www.noon.com/uae-en/electronics-and-mobiles/laptops/').session;
    const detail={...candidate,source:'product' as const,sku:'N1',price:1800,description:'Full details',specifications:{RAM:'16 GB'}};
    const done=completeUaeTask(queued,candidate.url,detail);
    expect(done.tasks[0]?.state).toBe('done');expect(done.products[0]).toMatchObject({source:'product',sku:'N1',price:1800,description:'Full details'});
    expect(completeUaeTask(queued,candidate.url,{...detail,url:'https://uae.sharafdg.com/product/wrong/'}).tasks[0]?.state).toBe('pending');
  });
});

describe('retail queue recovery',()=>{
  const url=base().sourceUrl;
  const item=(id:number)=>listing('https://www.noon.com/uae-en/p/item-'+id+'/');
  it('acknowledges completed and failed candidates without consuming queue capacity',()=>{
    const initial=mergeUaeCandidates(base(),[item(1),item(2)],url).session;
    const previous=base({...initial,tasks:initial.tasks.map((t,i)=>({...t,state:i===0?'done':'failed'}))});
    const result=mergeUaeCandidates(previous,[item(1),item(2),item(3),item(4),item(3)],url,new Date(),1);
    expect(result.accepted).toEqual([item(1).url,item(2).url,item(3).url]);
    expect(result.session.tasks.map(t=>t.state)).toEqual(['done','failed','pending']);
    expect(result.session.products).toHaveLength(3);
  });
  it('never acknowledges a new candidate before queue capacity becomes available',()=>{
    const initial=mergeUaeCandidates(base(),[item(1)],url).session;
    const full=mergeUaeCandidates(initial,[item(2),item(1)],url,new Date(),1);
    expect(full.accepted).toEqual([item(1).url]);expect(full.session.tasks).toHaveLength(1);
    const completed=completeUaeTask(initial,item(1).url,{...item(1),source:'product'});
    expect(mergeUaeCandidates(completed,[item(2)],url,new Date(),1).accepted).toEqual([item(2).url]);
  });
  it('freezes pending tasks, rejects old replies, and clears only pending work',()=>{
    const initial=mergeUaeCandidates(base(),[item(1),item(2),item(3)],url).session;
    const complete=completeUaeTask(initial,item(1).url,{...item(1),source:'product'});
    const s=base({...complete,tasks:complete.tasks.map((t,i)=>i===1?{...t,state:'failed',error:'TIMEOUT'}:t)});
    const off=changeUaeListing(s,'off');
    expect(off.tasks).toBe(s.tasks);
    expect(mergeUaeCandidates(off,[item(4)],url).accepted).toEqual([]);
    const enabled=changeUaeListing(off,'on');
    expect(sameUaeGeneration(enabled,s)).toBe(false);
    expect(mergeUaeCandidates(enabled,[item(3)],url).session.tasks).toHaveLength(3);
    const clear=changeUaeListing({...enabled,paused:true},'clear');
    expect(clear.paused).toBe(true);
    expect(clear.listingEnabled).toBe(false);
    expect(clear.products).toBe(s.products);
    expect(clear.tasks.map(t=>t.state)).toEqual(['done','failed']);
    expect(sameUaeGeneration(clear,enabled)).toBe(false);
    expect(mergeUaeCandidates(changeUaeListing(clear,'on'),[item(3)],url).session.products).toHaveLength(3);
  });
  it('rejects origin changes and stale results after stop, pause, resume or tab switch',()=>{
    const s=base();
    expect(uaeSourceCompatible(s,item(1).url)).toBe(true);
    expect(uaeSourceCompatible(s,'https://noon.com/uae-en/p/item-1/')).toBe(false);
    expect(sameUaeGeneration(s,s)).toBe(true);
    for(const changed of [{active:false},{paused:true},{sourceTabId:2},{generation:1},{id:'other'}]){
      expect(sameUaeGeneration({...s,...changed},s)).toBe(false);
    }
  });
});

it('does not merge Yandex cards with a changed seller or market SKU; keeps listing observations separate',()=>{
  const url='https://market.yandex.ru/card/example/100000001',source='https://market.yandex.ru/search';
  const row:UaeProduct={...listing(url),sku:'100000001',marketSku:'200000001',sellerId:'300001',currency:'RUB',price:null,payPrice:100,parserVersion:'yandex/1',priceObservations:[{kind:'pay',amount:100,currency:'RUB',source:'listing',evidence:'fixture',observedAt:'2025-01-01'}]};
  const initial=mergeUaeCandidates(base({market:'yandexmarket',sourceUrl:source}),[row],source).session;
  const detail:UaeProduct={...row,source:'product',payPrice:null,priceObservations:[],description:'Details'};
  expect(completeUaeTask(initial,url,{...detail,sellerId:'300002'})).toBe(initial);
  expect(completeUaeTask(initial,url,{...detail,marketSku:'200000002'})).toBe(initial);
  const done=completeUaeTask(initial,url,detail);
  expect(done.tasks[0]?.state).toBe('done');
  expect(done.products[0]).toMatchObject({payPrice:null,source:'product',listingPriceObservations:row.priceObservations});
});
