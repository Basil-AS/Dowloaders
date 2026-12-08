import type { PricePoint } from './price-watch';
import { totalPricing,comparablePricing } from './price-total';
export function priceSeriesKey(p:PricePoint){
  return JSON.stringify([p.currency,p.source,p.variantId??null,p.selectedOption??null]);
}
export function chartObservations(points:readonly PricePoint[],key:string,days:number){
  const valid=points.filter(p=>Number.isFinite(p.at)&&priceSeriesKey(p)===key&&totalPricing(p).displayAmount!=null)
    .slice().sort((a,b)=>a.at-b.at);
  const end=valid.at(-1)?.at??0;
  return valid.filter(p=>!days||p.at>=end-days*86400000).map(p=>({point:p,pricing:totalPricing(p)}));
}
/** Price history never draws a line between different payment/customs bases.
 * A missing duty is not a zero or an actual total. */
export function primarySegments(rows:ReturnType<typeof chartObservations>){
  const segments:typeof rows[]=[];
  for(const row of rows){
    const last=segments.at(-1),previous=last?.at(-1);
    if(last&&previous&&comparablePricing(previous.pricing,row.pricing))last.push(row);
    else segments.push([row]);
  }
  return segments;
}
