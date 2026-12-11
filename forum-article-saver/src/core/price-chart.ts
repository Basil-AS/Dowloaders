import { priceVariantKey,type PricePoint } from './price-watch';
import { totalPricing } from './price-total';
export function priceSeriesKey(p:PricePoint){
  return JSON.stringify([p.currency,p.source,priceVariantKey(p)]);
}
export function chartObservations(points:readonly PricePoint[],key:string,days:number){
  const valid=points.filter(p=>Number.isFinite(p.at)&&priceSeriesKey(p)===key&&totalPricing(p).amount!=null)
    .slice().sort((a,b)=>a.at-b.at);
  const end=valid.at(-1)?.at??0;
  return valid.filter(p=>!days||p.at>=end-days*86400000).map(p=>({point:p,pricing:totalPricing(p)}));
}
/** Never join prices with different payment bases. */
export function primarySegments(rows:ReturnType<typeof chartObservations>){
  const segments:typeof rows[]=[];
  for(const row of rows){
    const last=segments.at(-1),previous=last?.at(-1);
    if(last&&previous&&priceSeriesKey(previous.point)===priceSeriesKey(row.point)&&previous.pricing.currency===row.pricing.currency&&previous.pricing.paymentBasis===row.pricing.paymentBasis)last.push(row);
    else segments.push([row]);
  }
  return segments;
}
/** Default view includes every observation in the selected currency.
 * Source and variant remain separate series, never a merged price trend. */
export function chartHistory(points:readonly PricePoint[],currency:string|null,key:string,days:number){
  const valid=points.filter(p=>Number.isFinite(p.at)&&p.currency===currency&&(!key||priceSeriesKey(p)===key)&&totalPricing(p).amount!=null)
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

/** A selection identifies an observation instead of a moving array index. */
export function observationKey(p:PricePoint){
  const price=totalPricing(p);
  return JSON.stringify([p.at,priceSeriesKey(p),p.price,p.card,p.coupon,p.wallet,price.total,price.dutyRub,price.dutyBasis,price.approximate,price.lowerBound]);
}
type ChartRows=ReturnType<typeof chartHistory>;
export function latestPriceObservation(points:readonly PricePoint[]){
  return points.reduce<PricePoint|undefined>((best,p)=>Number.isFinite(p.at)&&totalPricing(p).amount!=null&&(!best||p.at>=best.at)?p:best,undefined);
}
export function selectedObservation(rows:ChartRows,key:string|null){
  return rows.find(r=>key!==null&&observationKey(r.point)===key)??rows.at(-1);
}
export function nearestObservation(rows:ChartRows,at:number){
  return rows.reduce<ChartRows[number]|undefined>((best,r)=>!best||Math.abs(r.point.at-at)<Math.abs(best.point.at-at)?r:best,undefined);
}
export function comparableRange(rows:ChartRows,reference:ChartRows[number]){
  const values=rows.filter(r=>priceSeriesKey(r.point)===priceSeriesKey(reference.point)&&r.pricing.currency!=null&&r.pricing.currency===reference.pricing.currency&&r.pricing.paymentBasis===reference.pricing.paymentBasis)
    .map(r=>r.pricing.amount).filter((n):n is number=>typeof n==='number'&&Number.isFinite(n));
  return values.length?{low:Math.min(...values),high:Math.max(...values),count:values.length}:null;
}
/** Reuse a human variant label only when an observation verifies both fields. */
export function chartVariantLabel(p:PricePoint,points:readonly PricePoint[]){
  const readable=(value:string|null|undefined)=>value&&(!p.variantId||!value.includes(p.variantId))?value:null;
  const current=readable(p.selectedOption);
  if(current)return current;
  if(!p.variantId)return null;
  const labels=[...new Set(points.filter(x=>x.variantId===p.variantId).map(x=>readable(x.selectedOption)).filter((value):value is string=>!!value))];
  return labels.length===1?labels[0]??null:null;
}
/** Label anonymous variants consistently within the retained history. */
export function chartVariantDisplay(p:PricePoint,points:readonly PricePoint[],ru:boolean):string|null {
  const name=chartVariantLabel(p,points);
  if(!p.variantId)return name;
  const ids=[...new Set(points.flatMap(point=>point.variantId?[point.variantId]:[]))].sort();
  const number=ids.indexOf(p.variantId)+1;
  const duplicateName=!!name&&ids.some(id=>id!==p.variantId&&points.some(point=>point.variantId===id&&point.selectedOption===name));
  if(name&&!duplicateName)return name;
  if(ids.length<=1)return name;
  const anonymous=(ru?'Вариант ':'Variant ')+number;
  return name?name+' · '+anonymous:anonymous;
}

/** Preserve exact integer values on price ticks, including close high prices. */
export function chartAxisPrice(value:number,locale:string,step=1){
  if(value>=1e15)return value.toExponential(9);
  const digits=Math.max(0,Math.min(8,Math.ceil(-Math.log10(step))));
  return new Intl.NumberFormat(locale,{maximumFractionDigits:digits}).format(value);
}

/** Include the time when ticks may land on the same calendar day. */
export function chartAxisDate(at:number,first:number,last:number,locale:string,showIntermediate:boolean){
  const sameDay=new Date(first).toDateString()===new Date(last).toDateString();
  const options:Intl.DateTimeFormatOptions=sameDay
    ? {hour:'2-digit',minute:'2-digit'}
    : showIntermediate&&last-first<3*86_400_000
      ? {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}
      : {month:'short',day:'numeric'};
  return new Intl.DateTimeFormat(locale,options).format(at);
}

export function chartGeometry(width:number,axisLabelLength=0){
  const w=Math.max(160,Math.floor(width)||640),height=w<480?150:172;
  const left=Math.min(Math.floor(w*0.45),Math.max(w<480?58:78,axisLabelLength*7+16));
  return {width:w,height,left,right:w-12,top:10,bottom:height-27};
}
