import { totalPricing,comparablePricing } from './price-total';
import { wbProductId,wbProductUrl,type WbProduct } from './wildberries';
import { customsInput, customsSnapshot, type CustomsRate, type CustomsSnapshot } from './customs';
import { aliPageKey, aliProductId, type AliProduct } from './aliexpress';
import { ozonSku, type OzonProduct } from './ozon';

export const WATCH_PREFIX = 'priceWatch:';
export const WATCH_INTERVAL_KEY = 'priceWatchIntervalMinutes';
export const DEFAULT_WATCH_MINUTES = 660 as const;
// Existing marketplace protection cooldown is independent of the chosen frequency.
export const INTERVAL = DEFAULT_WATCH_MINUTES * 60_000;
export const WATCH_INTERVALS = [30,60,180,360,660,720,1440,2880,10080,0] as const;
export type WatchMinutes = typeof WATCH_INTERVALS[number];
export function isWatchMinutes(value:unknown):value is WatchMinutes {
  return typeof value==='number' && WATCH_INTERVALS.some(n=>n===value);
}
export function defaultWatchMinutes(value:unknown):WatchMinutes {
  return isWatchMinutes(value)?value:DEFAULT_WATCH_MINUTES;
}
export function watchMinutes(w:Pick<Watch,'intervalMinutes'>,fallback:WatchMinutes):WatchMinutes {
  return isWatchMinutes(w.intervalMinutes)?w.intervalMinutes:fallback;
}
export function nextWatchCheck(checked:number,minutes:WatchMinutes):number {
  return minutes===0?0:checked+minutes*60_000;
}
export type Product = OzonProduct | AliProduct | WbProduct;
export type ObservationSource='page'|'public'|'browser';

export function watchTarget(value: string) {
  let u: URL;
  try { u = new URL(value); } catch { return null; }
  if (u.username || u.password || u.port) return null;
  const wb=wbProductId(u);
  if(wb)return {id:'wb:'+wb,url:wbProductUrl(wb),market:'Wildberries'};
  const sku = ozonSku(u);
  if (sku) return { id: 'ozon:' + sku, url: u.origin + u.pathname, market: 'Ozon' };
  const id = aliProductId(u);
  const url = aliPageKey(u);
  if (!id || !url) return null;
  const variant = new URL(url).searchParams.get('sku_id');
  return { id: 'ali:' + id + (variant ? ':' + variant : ''), url, market: 'AliExpress' };
}

export function watchOrigins(url:string):string[]{
  const t=watchTarget(url);if(!t)return [];
  const origins=t.market==='AliExpress'?['https://aliexpress.ru','https://www.aliexpress.ru']:t.market==='Ozon'?['https://ozon.ru','https://www.ozon.ru']:['https://www.wildberries.ru','https://wildberries.ru'];
  return [...new Set([new URL(t.url).origin,...origins])].map(origin=>origin+'/*');
}
export function priceVariantKey(p:{variantId?:string|null;selectedOption?:string|null}){
  return p.variantId?'id:'+p.variantId:p.selectedOption?'label:'+p.selectedOption:null;
}
export function pricePoint(p: Product, at = Date.now(), source: ObservationSource = 'page', rate: CustomsRate | null = null) {
  const ali = 'skuId' in p ? p : null;
  const ozon = 'cardPrice' in p ? p : null;
  const wb='walletPrice' in p?p:null;
  const input = customsInput(p);
  return {
    at, source, price: p.price, currency: p.currency, original: p.originalPrice,
    dutyRub: input.quoteRub,
    dutyApproximate: input.quoteApproximate,
    customs: customsSnapshot(input,rate) as CustomsSnapshot | undefined,
    card: ozon?.cardPrice ?? null, coupon: ali?.couponPrice ?? null,
    ...(ali?{variantId:ali.skuId}:{}),
    ...(wb?{wallet:wb.walletPrice,variantId:wb.variantId,selectedOption:wb.selectedOption,delivery:wb.delivery,warehouse:wb.warehouse,sellerRating:wb.sellerRating,rating:wb.rating,ratingsCount:wb.ratingsCount}:{}),
    discount: ali?.discountPercent ?? (p.price != null && p.originalPrice && p.originalPrice > p.price
      ? Math.round(100 * (1 - p.price / p.originalPrice)) : null),
    offer: ali?.plannedOffer ?? null,
    terms: [...new Set([...(wb?.promotions??[]),...(ozon?.couponTerms ?? []), ali?.couponAmount != null ? ali.couponAmount + ' ₽' : null, ali?.couponTerms, ali?.promotionText, ...(ali?.coupons ?? []).map(c =>
      [c.amount != null ? c.amount + ' ₽' : '', c.terms, c.expiresText].filter(Boolean).join(' · '))].filter((v): v is string => !!v))].slice(0,12)
  };
}
export type PricePoint = ReturnType<typeof pricePoint>;
export interface Watch {
  id: string; url: string; title: string; market: string; points: PricePoint[];
  next: number; checked: number; error: string; notify: boolean;
  instanceId?:string; checkingAt?:number; failures?:number;
  /** Null/absent inherits the global frequency; 0 pauses automatic checks. */
  intervalMinutes?: WatchMinutes | null;
}
export function fell(previous: PricePoint | undefined, current: PricePoint) {
  return !!previous && previous.source === current.source && priceVariantKey(previous)===priceVariantKey(current) && !!current.currency && previous.currency === current.currency &&
    samePriceDrop(previous,current);
}

function samePriceDrop(previous:PricePoint,current:PricePoint){
  const a=totalPricing(previous),b=totalPricing(current);
  return comparablePricing(a,b)&&a.displayAmount!=null&&b.displayAmount!=null&&b.displayAmount<a.displayAmount;
}

/** A transient failure must not postpone the next attempt by the full 11h interval. */
export function retryWatchCheck(at:number,minutes:WatchMinutes,failures:number){
  return minutes===0?0:at+Math.min(minutes,15*Math.pow(2,Math.min(3,Math.max(0,failures-1))))*60_000;
}
export function appendObservation(points:readonly PricePoint[],point:PricePoint):PricePoint[]{
  return [...points,point].sort((a,b)=>a.at-b.at).slice(-180);
}

/** Old versions scheduled transient failures at the full interval. Keep the
 * observation history and protection block, but allow a bounded retry. */
export function recoverWatchSchedule<T extends Omit<Watch,'points'>>(w:T,fallback:WatchMinutes):T{
  const minutes=watchMinutes(w,fallback);
  if(!w.error||w.failures!=null||minutes===0||!Number.isFinite(w.checked)||w.checked<0||!Number.isFinite(w.next))return w;
  return {...w,failures:1,next:Math.min(w.next,retryWatchCheck(w.checked,minutes,1))};
}
