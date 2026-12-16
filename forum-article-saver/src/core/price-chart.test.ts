import { it,expect } from 'vitest';
import { chartObservations,chartHistory,groupedHistory,priceSeriesKey,primarySegments,observationKey,selectedObservation,nearestObservation,comparableRange,chartVariantLabel,chartVariantDisplay,chartGeometry,chartAxisPrice,chartAxisDate,latestPriceObservation } from './price-chart';
import type { PricePoint } from './price-watch';
const p=(at:number,extra:Partial<PricePoint>={}):PricePoint=>({at,source:'page',price:100,currency:'RUB',original:200,card:90,coupon:null,dutyRub:10,dutyApproximate:false,customs:undefined,discount:50,offer:null,terms:[],...extra});
it('sorts by time, preserves old observations, filters source/variant and compares payment prices independently of duty',()=>{
  const data=[p(3,{dutyRub:null}),p(1),p(2,{card:80}),p(4,{source:'public'}),p(5,{variantId:'123'})];
  const rows=chartObservations(data,priceSeriesKey(data[0]!),0);
  expect(rows.map(r=>r.point.at)).toEqual([1,2,3]);
  expect(rows.map(r=>r.pricing.total)).toEqual([100,90,null]);
  expect(primarySegments(rows).map(s=>s.length)).toEqual([3]);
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

it('pins historical price/duty while new observations arrive and follows the newest when unpinned',()=>{
  const a=p(1,{price:51733,card:null,dutyRub:5717,dutyApproximate:true}),b=p(2,{price:50686,card:null,dutyRub:5560,dutyApproximate:true}),c=p(3,{price:50000,card:null,dutyRub:5500,dutyApproximate:true});
  const rows=chartHistory([a,b,c],'RUB','',0);
  expect(selectedObservation(rows,observationKey(a))?.pricing.total).toBe(57450);
  expect(selectedObservation(rows,null)?.pricing.total).toBe(55500);
  expect(selectedObservation(rows.slice(1),observationKey(a))?.point).toBe(c);
  expect(nearestObservation(rows,1.1)?.point).toBe(a);
  expect(comparableRange(rows,rows[2]!)).toEqual({low:50000,high:51733,count:3});
  expect(latestPriceObservation([a,c,b])).toBe(c);
  expect(latestPriceObservation([a,{...a,price:123}])?.price).toBe(123);
});
it('does not present an infinite or incompatible minimum and does not guess variant labels',()=>{
  const a=p(1,{currency:null}),rows=chartHistory([a],null,'',0);
  expect(comparableRange(rows,rows[0]!)).toBeNull();
  const id=p(2,{variantId:'3636441080'}),label=p(3,{selectedOption:'512 ГБ'});
  expect(chartVariantLabel(id,[label])).toBeNull();
  expect(chartVariantLabel(id,[p(4,{variantId:id.variantId,selectedOption:'512 ГБ'})])).toBe('512 ГБ');
  expect(chartGeometry(1100).height).toBeLessThan(180);
  expect(chartGeometry(280).right).toBeGreaterThan(chartGeometry(280).left);
});


it('keeps large price axis labels legible and distinguishes ticks on the same day',()=>{
  const label=chartAxisPrice(987_654_321,'ru-RU');
  expect(label.replace(/\D/g,'')).toBe('987654321');
  expect(chartGeometry(280,label.length).left).toBeLessThan(chartGeometry(280,label.length).right);
  expect(chartAxisPrice(1e20,'en-GB')).toMatch(/e\+/);
  expect(new Set([0,1,2,3].map(i=>chartAxisPrice(i/3,'en-GB',1/3))).size).toBe(4);
  const first=new Date(2026,11,10,9).getTime(),last=new Date(2026,11,11,12).getTime();
  const labels=[first,first+3*3600000,last].map(at=>chartAxisDate(at,first,last,'en-GB',true));
  expect(new Set(labels).size).toBe(labels.length);
});


it('uses readable variant names or short stable numbers without exposing marketplace identifiers',()=>{
  const a=p(1,{variantId:'12000061202670642'}),b=p(2,{variantId:'12000061202670643'});
  expect(chartVariantDisplay(a,[a],true)).toBeNull();
  expect(chartVariantDisplay(a,[b,a],true)).toBe('Вариант 1');
  expect(chartVariantDisplay({...a,selectedOption:a.variantId},[a,b],true)).toBe('Вариант 1');
  expect(chartVariantDisplay(b,[a,b],false)).toBe('Variant 2');
  expect(chartVariantDisplay(a,[{...a,source:'browser'},b,a],true)).toBe('Вариант 1');
  const named={...a,selectedOption:'512 ГБ'};
  expect(chartVariantDisplay(a,[named,b],true)).toBe('512 ГБ');
  expect(chartVariantDisplay(named,[named,{...b,selectedOption:'512 ГБ'}],true)).toBe('512 ГБ · Вариант 1');
  expect(chartVariantDisplay(p(3,{selectedOption:'Чёрный'}),[],true)).toBe('Чёрный');
});

it('selects the same nearest observation at equal distances and duplicate timestamps',()=>{
  const rows=chartHistory([p(30),p(10,{price:101}),p(10,{price:102}),p(20),p(30,{price:103})],'RUB','',0);
  for(const at of [-1,10,11,15,20,25,30,31,100,NaN]){
    const linear=rows.reduce<typeof rows[number]|undefined>((best,r)=>!best||Math.abs(r.point.at-at)<Math.abs(best.point.at-at)?r:best,undefined);
    expect(nearestObservation(rows,at)).toBe(linear);
  }
  expect(nearestObservation([],10)).toBeUndefined();
});
