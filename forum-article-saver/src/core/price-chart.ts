import { priceVariantKey,type PricePoint } from './price-watch';
import { totalPricing,comparablePricing } from './price-total';
export function priceSeriesKey(p:PricePoint){
  return JSON.stringify([p.currency,p.source,priceVariantKey(p)]);
}
export function chartObservations(points:readonly PricePoint[],key:string,days:number){
  const valid=points.filter(p=>Number.isFinite(p.at)&&priceSeriesKey(p)===key&&totalPricing(p).displayAmount!=null)
    .slice().sort((a,b)=>a.at-b.at);
  const end=valid.at(-1)?.at??0;
  return valid.filter(p=>!days||p.at>=end-days*86400000).map(p=>({point:p,pricing:totalPricing(p)}));
}
/** Never join different payment or duty bases. */
export function primarySegments(rows:ReturnType<typeof chartObservations>){
  const segments:typeof rows[]=[];
  for(const row of rows){
    const last=segments.at(-1),previous=last?.at(-1);
    if(last&&previous&&priceSeriesKey(previous.point)===priceSeriesKey(row.point)&&comparablePricing(previous.pricing,row.pricing))last.push(row);
    else segments.push([row]);
  }
  return segments;
}
/** Default view includes every observation in the selected currency.
 * Source and variant remain separate series, never a merged price trend. */
export function chartHistory(points:readonly PricePoint[],currency:string|null,key:string,days:number){
  const valid=points.filter(p=>Number.isFinite(p.at)&&p.currency===currency&&(!key||priceSeriesKey(p)===key)&&totalPricing(p).displayAmount!=null)
    .slice().sort((a,b)=>a.at-b.at);
  const end=valid.at(-1)?.at??0;
  return valid.filter(p=>!days||p.at>=end-days*86400000).map(p=>({point:p,pricing:totalPricing(p)}));
}
export function groupedHistory(rows:ReturnType<typeof chartHistory>){
  const groups=new Map<string,typeof rows>();
  for(const row of rows){
    const key=priceSeriesKey(row.point),group=groups.get(key)??[];
    group.push(row);groups.set(key,group);
  }
  return [...groups.entries()];
}
