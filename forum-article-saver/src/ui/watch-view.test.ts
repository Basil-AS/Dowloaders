import {describe,expect,it} from 'vitest';
import {selectWatchPage,WATCH_PAGE_SIZE,watchInProgress} from './watch-view';
import type {Watch} from '../core/price-watch';

const make=(id:number,patch:Partial<Watch>={}):Watch=>({
  id:'ozon:'+id,title:'Товар '+id,market:'Ozon',url:'https://example.test/'+id,
  points:[],next:0,checked:1000,error:'',notify:false,...patch,
});
const defaults={query:'',market:'',filter:'all' as const,page:1,now:2000,minutes:60 as const,checking:new Set<string>()};
describe('price-watch workspace view',()=>{
  it('filters by title, exact marketplace and ID without altering the input',()=>{
    const a=make(123),b=make(456,{market:'Wildberries',id:'wb:456',title:'Другой товар'});
    const items=[a,b];
    expect(selectWatchPage(items,{...defaults,query:' ТОвАр 123 '}).rows).toEqual([a]);
    expect(selectWatchPage(items,{...defaults,query:'456',market:'Wildberries'}).rows).toEqual([b]);
    expect(selectWatchPage(items,{...defaults,query:'456',market:'Ozon'}).total).toBe(0);
    expect(items).toEqual([a,b]);
  });
  it('distinguishes checking, failed, and manual watches, including inherited intervals',()=>{
    const a=make(1,{checkingAt:1500}),b=make(2,{error:'TIMEOUT'}),c=make(3,{intervalMinutes:0}),d=make(4,{checkingAt:500}),e=make(5);
    const items=[a,b,c,d,e];
    expect(watchInProgress(a,2000)).toBe(true);
    expect(watchInProgress(a,150000)).toBe(false);
    expect(watchInProgress(d,2000)).toBe(false);
    expect(selectWatchPage(items,{...defaults,filter:'checking',checking:new Set([e.id])}).rows).toEqual([a,e]);
    expect(selectWatchPage(items,{...defaults,filter:'errors'}).rows).toEqual([b]);
    expect(selectWatchPage(items,{...defaults,filter:'manual'}).rows).toEqual([c]);
    expect(selectWatchPage(items,{...defaults,filter:'manual',minutes:0}).rows).toEqual(items);
  });
  it('limits visible rows and clamps pages after filtering or deletion',()=>{
    const items=Array.from({length:WATCH_PAGE_SIZE*2+1},(_,i)=>make(i));
    const first=selectWatchPage(items,defaults),last=selectWatchPage(items,{...defaults,page:99});
    expect(first.rows).toHaveLength(WATCH_PAGE_SIZE);
    expect(first.total).toBe(items.length);
    expect(last).toMatchObject({page:3,pages:3,rows:[items.at(-1)]});
    expect(selectWatchPage(items.slice(0,2),{...defaults,page:3})).toMatchObject({page:1,pages:1,total:2});
    expect(selectWatchPage([],{...defaults,page:0})).toEqual({rows:[],page:1,pages:1,total:0});
  });
});
