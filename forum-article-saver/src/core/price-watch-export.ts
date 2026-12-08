import { totalPricing } from './price-total';
import type { Watch, WatchMinutes } from './price-watch';

export function exportPriceHistoryJson(items:readonly Watch[],minutes:WatchMinutes,at=Date.now()):string {
  return JSON.stringify({schemaVersion:1,exportedAt:new Date(at).toISOString(),defaultIntervalMinutes:minutes,items:items.map(w=>({...w,points:w.points.map(p=>({pricing:totalPricing(p),...p}))}))},null,2);
}
// CSV is a flat observation table; the JSON export is the lossless source.
// Marketplace strings are untrusted: stop Excel/Calc from evaluating formula
// prefixes, including leading spaces and tabs. Quote every textual value.
function csvCell(value:string|number|boolean|null|undefined):string{
  if(value==null)return '';
  if(typeof value==='number')return Number.isFinite(value)?String(value):'';
  if(typeof value==='boolean')return String(value);
  const safe=/^[\t\r\n]|^[\s\u0000-\u001f]*[=+\-@]/u.test(value)?"'"+value:value;
  return '"'+safe.replace(/"/g,'""')+'"';
}
const columns=['market','product_id','title','url','observed_at_utc','source','currency','final_price','discounted_price','payment_basis','final_duty_rub','duty_basis','final_approximate','final_lower_bound','customs_value_basis_rub','price','original_price','card_price','coupon_price','discount_percent',
  'marketplace_duty_rub','marketplace_duty_approximate','calculated_customs_rub','calculation_lower_bound','customs_fee_rub','calculated_duty_eur',
  'customs_scope','weight_kg','weight_kind','weight_label','eur_rub','rate_effective_date','rate_request_date','rate_source','rate_provider','rate_fetched_at_utc',
  'rules_version','offer','terms_json','wb_wallet_price','variant_id','selected_option','delivery','warehouse','seller_rating','product_rating','ratings_count'] as const;
const iso=(at:number|undefined)=>typeof at==='number'&&Number.isFinite(at)&&Math.abs(at)<=8.64e15?new Date(at).toISOString():undefined;
export function exportPriceHistoryCsv(items:readonly Watch[]):string{
  const lines=[columns.join(',')];
  for(const w of items)for(const p of w.points){
    const c=p.customs,r=c?.rate,e=c?.estimate,t=totalPricing(p);
    lines.push([w.market,w.id,w.title,w.url,iso(p.at),p.source,p.currency,t.total,t.amount,t.paymentBasis,t.dutyRub,t.dutyBasis,t.approximate,t.lowerBound,t.customsPriceRub,p.price,p.original,p.card,p.coupon,p.discount,
      p.dutyRub,p.dutyApproximate,e?.amountRub,e?.lowerBound,e?.feeRub,e?.dutyEur,
      c?.scope,c?.weight?.kg,c?.weight?.kind,c?.weight?.label,r?.rubPerEur,r?.effectiveDate,r?.requestDate,r?.source,r?.provider,iso(r?.fetchedAt),
      e?.rulesVersion,p.offer,JSON.stringify(p.terms??[]),p.wallet,p.variantId,p.selectedOption,p.delivery,p.warehouse,p.sellerRating,p.rating,p.ratingsCount].map(csvCell).join(','));
  }
  return '\uFEFF'+lines.join('\r\n')+'\r\n';
}
