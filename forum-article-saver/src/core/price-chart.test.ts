import { it,expect } from 'vitest';
import { chartObservations,chartHistory,groupedHistory,priceSeriesKey,primarySegments } from './price-chart';
import type { PricePoint } from './price-watch';
const p=(at:number,extra:Partial<PricePoint>={}):PricePoint=>({at,source:'page',price:100,currency:'RUB',original:200,card:90,coupon:null,dutyRub:10,dutyApproximate:false,customs:undefined,discount:50,offer:null,terms:[],...extra});
it('sorts by time, preserves old observations, filters source/variant and leaves unknown duty unconnected',()=>{
  const data=[p(3,{dutyRub:null}),p(1),p(2,{card:80}),p(4,{source:'public'}),p(5,{variantId:'123'})];
  const rows=chartObservations(data,priceSeriesKey(data[0]!),0);
  expect(rows.map(r=>r.point.at)).toEqual([1,2,3]);
  expect(rows.map(r=>r.pricing.total)).toEqual([100,90,null]);
  expect(primarySegments(rows).map(s=>s.length)).toEqual([2,1]);
  expect(data.map(x=>x.at)).toEqual([3,1,2,4,5]);
});

it('keeps observations of the same stable variant together when a display label is missing',()=>{
 const a=p(1,{variantId:'1234',selectedOption:'512 ГБ'}),b=p(2,{variantId:'1234',selectedOption:null});
 expect(priceSeriesKey(a)).toBe(priceSeriesKey(b));
 expect(priceSeriesKey(a)).not.toBe(priceSeriesKey(p(3,{variantId:'9876',selectedOption:'512 ГБ'})));
});

it('shows manual, legacy public and automatic observations by default without joining different series',()=>{
 const data=[p(3,{source:'browser',price:90}),p(1),p(2,{source:'public'}),p(4,{variantId:'456'}),p(5,{currency:'USD'})];
 const rows=chartHistory(data,'RUB','',0);
 expect(rows.map(r=>r.point.at)).toEqual([1,2,3,4]);
 expect(groupedHistory(rows).map(([,g])=>g.length)).toEqual([1,1,1,1]);
 expect(chartHistory(data,'RUB',priceSeriesKey(data[0]!),0).map(r=>r.point.at)).toEqual([3]);
});
