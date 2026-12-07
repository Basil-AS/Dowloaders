import { customsInput, customsSnapshot, type CustomsRate, type CustomsSnapshot } from './customs';
import { aliPageKey, aliProductId, type AliProduct } from './aliexpress';
import { ozonSku, type OzonProduct } from './ozon';

export const WATCH_PREFIX = 'priceWatch:';
export const INTERVAL = 11 * 60 * 60 * 1000;
export type Product = OzonProduct | AliProduct;

export function watchTarget(value: string) {
  let u: URL;
  try { u = new URL(value); } catch { return null; }
  if (u.username || u.password || u.port) return null;
  const sku = ozonSku(u);
  if (sku) return { id: 'ozon:' + sku, url: u.origin + u.pathname, market: 'Ozon' };
  const id = aliProductId(u);
  const url = aliPageKey(u);
  if (!id || !url) return null;
  const variant = new URL(url).searchParams.get('sku_id');
  return { id: 'ali:' + id + (variant ? ':' + variant : ''), url, market: 'AliExpress' };
}

export function pricePoint(p: Product, at = Date.now(), source: 'page'|'public' = 'page', rate: CustomsRate | null = null) {
  const ali = 'skuId' in p ? p : null;
  const ozon = 'cardPrice' in p ? p : null;
  const input = customsInput(p);
  return {
    at, source, price: p.price, currency: p.currency, original: p.originalPrice,
    dutyRub: input.quoteRub,
    dutyApproximate: input.quoteApproximate,
    customs: customsSnapshot(input,rate) as CustomsSnapshot | undefined,
    card: ozon?.cardPrice ?? null, coupon: ali?.couponPrice ?? null,
    discount: ali?.discountPercent ?? (p.price != null && p.originalPrice && p.originalPrice > p.price
      ? Math.round(100 * (1 - p.price / p.originalPrice)) : null),
    offer: ali?.plannedOffer ?? null,
    terms: [...new Set([...(ozon?.couponTerms ?? []), ali?.couponAmount != null ? ali.couponAmount + ' ₽' : null, ali?.couponTerms, ali?.promotionText, ...(ali?.coupons ?? []).map(c =>
      [c.amount != null ? c.amount + ' ₽' : '', c.terms, c.expiresText].filter(Boolean).join(' · '))].filter((v): v is string => !!v))].slice(0,12)
  };
}
export type PricePoint = ReturnType<typeof pricePoint>;
export interface Watch {
  id: string; url: string; title: string; market: string; points: PricePoint[];
  next: number; checked: number; error: string; notify: boolean;
}
export function fell(previous: PricePoint | undefined, current: PricePoint) {
  return !!previous && previous.source === current.source && !!current.currency && previous.currency === current.currency &&
    previous.price != null && current.price != null && current.price < previous.price;
}
