import {describe,it,expect} from 'vitest';
import {mergeUaeCandidates,completeUaeTask,type UaeSession} from './uae-session-model';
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
