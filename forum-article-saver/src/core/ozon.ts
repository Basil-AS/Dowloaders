import {buildJsonCollectionBlob,formatJsonCollection} from './json-collection';
import { productPricing,type CustomsRate } from './customs';
import { pricingText } from './price-total';
import {fieldValue,filled,OZON_FIELDS,withCommerceQuality} from './commerce-quality';
// Read only product-specific public data from the currently loaded Ozon document.
import { extractDelivery, extractProductCounts, extractSellerDetails } from './ozon-details';
import { extractOzonImages, extractOzonCoupons, labelledComposition, ozonDetailsState } from './ozon-enrichment';
import { extractOzonCustomsPayment, type OzonCustomsPayment } from './ozon-customs';
export const OZON_ORIGINS = ['https://ozon.ru/*', 'https://*.ozon.ru/*'];
export type OzonFormat = 'md' | 'json';
export interface OzonSeller {
  name: string | null;
  url: string | null;
  /** Public platform storefront is distinct from a merchant profile and numeric ID. */
  sellerType?:'platform_storefront';
  storefrontUrl?:string|null;
  identityEvidence?:'current-seller-express';
  /** Public store identity, when exposed by Ozon. */
  sellerId?: string | null;
  subscribersCount?: number | null;
  subscribersText?: string | null;
  rating: number | null;
  orders: string | null;
  tenure: string | null;
  premium?: boolean | null;
  premiumDescription?: string | null;
  ordersCount?: number | null;
  reviewCount?: number | null;
  reviewCountText?: string | null;
  productAverageRating?: number | null;
  /** Public brands listed in the specific 'Проверенные бренды магазина' section. */
  verifiedBrands?: string[] | null;
}
export interface OzonDelivery {
  method: string | null;
  etaText: string | null;
  costText: string | null;
  cost: number | null;
  includedInOrder: boolean | null;
  free: boolean | null;
  global: boolean | null;
  /** A snapshot of availability/pricing, not a promise for every destination. */
  locationDependent: true;
}
export interface OzonVariant {
  aspect: string;
  value: string;
  sku: string;
  price: number | null;
  available: boolean | null;
  selected: boolean;
  /** webAspects does not identify payment basis or seller by default. */
  priceBasis?: 'unknown';
  observedAt?: string;
  currency?: string|null;
}
export interface OzonBreadcrumb {
  /** Visual navigation order, including a possible brand/filter at the end. */
  position: number;
  name: string;
  url: string;
  kind: 'category' | 'filter';
  id?: string;
}
export interface OzonCaptureSource {
  kind: 'listing';
  listingType: 'search' | 'category' | 'seller';
  listingUrl: string;
  position: number;
  observedAt: string;
  sessionId?:string;
  page?:number|null;
  passId?:string;
}
export interface OzonProduct {
  sku: string;
  title: string;
  url: string;
  capturedAt: string;
  parserVersion?:string;
  currency: string | null;
  cardPrice: number | null;
  cardPriceLabel: string | null;
  couponTerms?: string[];
  price: number | null;
  originalPrice: number | null;
  available: boolean | null;
  rating: number | null;
  reviewCount: number | null;
  reviewCountScope?:'unknown';
  /** Only explicitly tracked extraction branches; absence means provenance unavailable. */
  fieldEvidence?:Record<string,{source:string;observedAt:string}>;
  sellerIdentityIssue?:'NON_SELLER_LINK';
  brand: string | null;
  description: string | null;
  composition: string | null;
  /** Public product gallery URLs, never image bytes, account avatars or review photos. */
  images?: string[];
  /** Observed lower sections are not a guarantee that every optional field exists. */
  detailsStatus?: 'observed' | 'deferred' | 'unconfirmed';
  detailSource?: 'html' | 'rendered';
  enrichmentWarning?: 'LAZY_DETAILS_UNAVAILABLE' | 'ANDROID_OPEN_CARD_REQUIRED' | 'DEFERRED_EXPLICIT_READ';
  characteristics: { name: string; values: string[] }[];
  variants?: OzonVariant[];
  /** Other sellers and faster offers; not the number of purchases. */
  alternativeOffersCount?: number | null;
  seller: OzonSeller | null;
  /** Product purchases and questions are not the same as merchant orders or reviews. */
  purchasesCount?: number | null;
  questionsCount?: number | null;
  deliveries?: OzonDelivery[];
  /** Explicit international/Ozon Global marker only; absent means unknown. */
  globalDelivery?: boolean | null;
  /** Ozon's own approximate customs surcharge shown separately from the price. */
  customsPayment?: OzonCustomsPayment | null;
  /** Optional for older recordings and pages without a breadcrumb widget. */
  breadcrumbs?: OzonBreadcrumb[];
  categoryPath?: string[];
  /** Provenance of a result fetched from an explicit main-listing collection. */
  captureSource?: OzonCaptureSource;
}
type Dict = Record<string, unknown>;
const obj = (x: unknown): Dict => x && typeof x === 'object' && !Array.isArray(x) ? x as Dict : {};
const arr = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const str = (x: unknown): string | null => typeof x === 'string' && x.trim() ? x.trim() : null;
const text = (x: unknown): string | null => str(x) ?? str(obj(x).text) ?? str(obj(x).content);
const parse = (s: string | null): unknown => { try { return JSON.parse(s ?? ''); } catch { return null; } };
const compact = (s: string) => s.replace(/\s+/g, ' ').trim();
const numeric = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  const s = str(v)?.replace(/[\s\u2009\u202f\u00a0₽]/g, '').replace(',', '.');
  return s && /^\d+(?:\.\d+)?$/.test(s) && Number.isFinite(Number(s)) ? Number(s) : null;
};
const rating = (v: unknown): number | null => { const n = numeric(v); return n !== null && n <= 5 ? n : null; };
const count = (v: unknown): number | null => { const n = numeric(v); return n !== null && Number.isSafeInteger(n) ? n : null; };

export function isOzonUrl(value: string | URL | undefined): boolean {
  try { const u = new URL(String(value)); return u.protocol === 'https:' && (u.hostname === 'ozon.ru' || u.hostname.endsWith('.ozon.ru')); }
  catch { return false; }
}
export function ozonSku(value: string | URL | undefined): string | null {
  if (!isOzonUrl(value)) return null;
  return new URL(String(value)).pathname.match(/^\/product\/(?:[^/]+-)?(\d+)\/?$/)?.[1] ?? null;
}
function cleanUrl(value: unknown, base: URL): string | null {
  try {
    const s = str(value); if (!s) return null;
    const u = new URL(s, base);
    if (!isOzonUrl(u)) return null;
    u.search = ''; u.hash = ''; return u.href;
  } catch { return null; }
}
/** Only breadcrumbs from the product's dedicated widget; never global navigation. */
export function parseOzonBreadcrumbs(doc: Document, pageUrl: URL): OzonBreadcrumb[] {
  const root = doc.querySelector('[data-widget="breadCrumbs"] ol');
  if (!root) return [];
  const result: OzonBreadcrumb[] = [];
  for (const item of root.querySelectorAll(':scope > li')) {
    const link = item.querySelector('a[href]');
    const name = str(link?.textContent);
    const target = cleanUrl(link?.getAttribute('href'), pageUrl);
    if (!name || !target) continue;
    const pathname = new URL(target).pathname;
    if (!pathname.startsWith('/category/')) continue;
    result.push({
      position: result.length + 1,
      name: compact(name),
      url: target,
      id: pathname.match(/-(\d+)\/?$/)?.[1],
      // A subpath after the category slug usually represents a brand/filter.
      kind: /^\/category\/[^/]+\/[^/]+/.test(pathname) ? 'filter' : 'category',
    });
  }
  return result;
}
function schemaProducts(doc: Document): Dict[] {
  const out: Dict[] = [];
  const walk = (x: unknown) => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    const o = obj(x);
    if (o['@type'] === 'Product' || arr(o['@type']).includes('Product')) out.push(o);
    arr(o['@graph']).forEach(walk);
  };
  doc.querySelectorAll('script[type="application/ld+json"]').forEach(el => walk(parse(el.textContent)));
  return out;
}
function widget(doc: Document, name: string): Dict {
  for (const el of doc.querySelectorAll('[id^="state-' + name + '-"][data-state]')) {
    const state = obj(parse(el.getAttribute('data-state')));
    if (Object.keys(state).length) return state;
  }
  return {};
}
const rich = (x: unknown): string | null => str(x) ?? str(arr(x).map(v => text(v) ?? '').join(' '));
function readable(doc: Document, value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  if (!/<[a-z][\s\S]*>/i.test(s)) return s;
  // Parse as an inert document. Never assign remote product description markup to innerHTML.
  const parsed = new (doc.defaultView?.DOMParser ?? DOMParser)().parseFromString(s, 'text/html');
  parsed.body.querySelectorAll('script,style,iframe').forEach(n => n.remove());
  parsed.body.querySelectorAll('br,p,li,div').forEach(n => n.append('\n'));
  return str(parsed.body.textContent);
}
function headingSection(doc: Document, labels: RegExp): string | null {
  const roots = doc.querySelectorAll('[id^="section-description"], [id^="section-characteristics"], [data-widget="webDescription"], [data-widget="webProductDescription"], [data-widget="webCharacteristics"], [data-widget="webProductCharacteristics"], [data-widget="webFullCharacteristics"]');
  for (const root of roots) {
    for (const el of root.querySelectorAll('h2,h3,h4,b,strong,div,span,dt,th')) {
      if (el.children.length || !labels.test(compact(el.textContent ?? ''))) continue;
      const sibling = el.nextElementSibling ?? el.parentElement?.nextElementSibling;
      const val = str(sibling?.textContent);
      if (val && !labels.test(compact(val))&&!/^(?:показать (?:полностью|еще|ещё)|show more|читать далее|свернуть)$/i.test(compact(val))) return val;
    }
  }
  return null;
}

export const OZON_PARSER_VERSION='ozon/4';
export function parseOzonProduct(doc: Document, url: URL, now = new Date()): OzonProduct | null {
  const sku = ozonSku(url);
  if (!sku) return null;
  const products = schemaProducts(doc);
  const schema = products.find(p => {
    const explicitSku=p.sku==null?null:String(p.sku);
    const explicitUrl=str(p.url);
    const urlSku=explicitUrl?ozonSku(explicitUrl):null;
    return (!explicitSku||explicitSku===sku)&&(!explicitUrl||urlSku===sku)&&(explicitSku===sku||urlSku===sku);
  });
  const main = widget(doc, 'webProductMainWidget'), detail = widget(doc, 'webDetailSKU');
  const widgetSku = str(main.sku) ?? str(detail.copyText) ?? (typeof main.sku === 'number' ? String(main.sku) : null);
  // A SPA can expose the new URL before the old card has been replaced.
  if ((widgetSku && widgetSku !== sku) || (!schema && widgetSku !== sku)) return null;
  const p = schema ?? {};
  const fieldEvidence:NonNullable<OzonProduct['fieldEvidence']>={};
  function pick<T>(field:string,...candidates:readonly (readonly [T|null|undefined,string])[]):T|null{
    for(const [value,source] of candidates){if(value!=null){fieldEvidence[field]={source,observedAt:now.toISOString()};return value;}}
    return null;
  }
  const title = str(widget(doc, 'webProductHeading').title) ?? str(p.name) ?? str(doc.querySelector('[data-widget="webProductHeading"] h1')?.textContent);
  if (!title) return null;
  const pr = widget(doc, 'webPrice'), offer = obj(Array.isArray(p.offers) ? p.offers[0] : p.offers);
  const priceRoot = doc.querySelector('[data-widget="webPrice"]');
  const paymentText = (priceRoot?.textContent ?? '').replace(/\s+/g, ' ');
  const visibleCard = paymentText.match(/([\d][\d\s.,]*₽)\s*(С банками|С Ozon Картой|С Озон Картой|С картой Ozon)/i);
  const visibleRegular = priceRoot?.querySelector('.tsHeadline500Medium')?.textContent;
  const visibleScore = (str(widget(doc,'webSingleProductScore').text) ?? doc.querySelector('[data-widget="webSingleProductScore"]')?.textContent ?? '').match(/([0-5](?:[.,]\d+)?)\s*[•·]\s*([\d\s\u202f]+)\s*отзыв/i);
  const score = widget(doc, 'webReviewProductScore'), aggregate = obj(p.aggregateRating);
  const specs = new Map<string, Set<string>>();
  const add = (name: unknown, values: unknown) => {
    const label = str(name); if (!label) return;
    const vv = (Array.isArray(values) ? values : [values]).map(text).filter((v): v is string => !!v).map(v => compact(v).replace(/,\s*$/, ''));
    if (!vv.length) return;
    const set = specs.get(label) ?? new Set<string>(); vv.forEach(v => set.add(v)); specs.set(label, set);
  };
  arr(p.additionalProperty).forEach(v => { const o = obj(v); add(o.name, o.value); });
  const addNested = (value: unknown, depth = 0): void => {
    if (depth > 6) return;
    if (Array.isArray(value)) { value.slice(0, 1000).forEach(v => addNested(v, depth + 1)); return; }
    const node = obj(value);
    if (!Object.keys(node).length) return;
    const label = rich(obj(node.title).textRs) ?? text(node.title) ?? text(node.name) ?? text(node.label);
    // Only structured specifications: no generic JSON dumps, analytics or user state.
    if (label && (node.values !== undefined || node.value !== undefined || node.valueText !== undefined)) {
      add(label, node.values ?? node.value ?? node.valueText);
    }
    for (const key of ['characteristics', 'groups', 'sections', 'list', 'items', 'properties']) {
      if (key in node) addNested(node[key], depth + 1);
    }
  };
  for (const name of [
    'webShortCharacteristics', 'webCharacteristics', 'webProductCharacteristics',
    'webFullCharacteristics', 'webProductSpecs', 'webSpecs',
  ]) addNested(widget(doc, name));
  const characteristicSelector = [
    '[id^="section-characteristics"]',
    '[data-widget="webCharacteristics"]',
    '[data-widget="webProductCharacteristics"]',
    '[data-widget="webFullCharacteristics"]',
    '[data-widget="webProductSpecs"]',
  ].join(', ');
  for (const root of doc.querySelectorAll(characteristicSelector)) {
    for (const dl of root.querySelectorAll('dl')) {
      add(dl.querySelector('dt')?.textContent, Array.from(dl.querySelectorAll('dd')).map(el => el.textContent));
    }
    for (const row of root.querySelectorAll('table tr')) {
      const headers = row.querySelectorAll('th, td');
      if (headers.length >= 2) add(headers[0]?.textContent, Array.from(headers).slice(1).map(el => el.textContent));
    }
  }
  const desc = widget(doc, 'webDescription'), desc2 = widget(doc, 'webProductDescription');
  // A collapsed "Show more" button is not a real description.
  const realDescription = (value: string | null): string | null => {
    const cleaned = value?.replace(/\s*(?:Показать полностью|Show more)\s*$/i, '').trim();
    return cleaned || null;
  };
  const description = pick('description',[realDescription(headingSection(doc, /^описание$/i)),'dom:description'],
    [realDescription(readable(doc, desc.description ?? desc2.description)),'state:description'],
    [realDescription(readable(doc, p.description)),'jsonld:description']);
  const formulaValue=(value:unknown)=>Array.isArray(value)?(value.length>0&&value.every(v=>typeof v==='string'&&v.trim())?value.join(', '):null):readable(doc,value);
  const composition = pick('composition',[headingSection(doc, /^(?:(?:полный )?состав(?:\s*\(inci\))?|ингредиенты|ingredients|composition|inci)[:：]?$/i),'dom:composition'],
    [formulaValue(desc.composition ?? desc.ingredients ?? desc2.composition ?? desc2.ingredients),'state:composition'],
    [formulaValue(p.ingredients ?? p.composition),'jsonld:composition'],
    [labelledComposition(description),'label:description'],[labelledComposition(readable(doc,p.description)),'jsonld:labelled-description']);
  const seller = widget(doc, 'webCurrentSeller'), cell = obj(seller.sellerCell);
  const sellerAnchor = doc.querySelector('[data-widget="webCurrentSeller"] a[href*="/seller/"], [data-widget="webCurrentSeller"] a[href*="/shop/"]');
  const rawSellerLink=str(obj(obj(cell.common).action).link);
  const profileLink=(raw:unknown)=>{const u=cleanUrl(raw,url);return u&&/^\/(?:seller|shop)\/[a-z0-9][a-z0-9-]*\/?$/i.test(new URL(u).pathname)?u:null;};
  const sellerUrl=profileLink(rawSellerLink)??profileLink(sellerAnchor?.getAttribute('href'));
  const nameLabel=text(obj(cell.centerBlock).title)??str(sellerAnchor?.textContent);
  const fullName=/(?:…|\.{3})$/.test(nameLabel??'')?str(sellerAnchor?.getAttribute('title')):null;
  const expressLink=cleanUrl(rawSellerLink,url);
  // Recognize only the known storefront route AND the explicit seller widget label.
  // A generic promotion, shipping logo or link outside webCurrentSeller is not a seller.
  const express=!!expressLink&&!sellerUrl&&/^\/highlight\/express\/?$/i.test(new URL(expressLink).pathname)&&/^ozon express$/i.test((fullName??nameLabel??'').trim());
  const invalidSellerLink=!!rawSellerLink&&!sellerUrl&&!express;
  const sellerName=invalidSellerLink?null:fullName??nameLabel;
  const sellerDetails = extractSellerDetails(doc, seller);
  const badge = obj(obj(seller.header).badge);
  const subscriberLabel = text(obj(badge.subscribed).text) ?? text(obj(badge.unsubscribed).text);
  const subscriberAction = obj(obj(obj(obj(badge.subscribed).common).action).params);
  const sellerId = subscriberAction.sellerId;
  const aspects = widget(doc, 'webAspects');
  const variants: OzonVariant[] = [];
  const variantsSeen = new Set<string>();
  for (const aspect of arr(aspects.aspects).map(obj)) {
    const aspectName = text(aspect.aspectName);
    if (!aspectName) continue;
    for (const entry of arr(aspect.variants).map(obj).slice(0, 60)) {
      const vsku = str(entry.sku) ?? (typeof entry.sku === 'number' ? String(entry.sku) : null);
      const data = obj(entry.data);
      const value = text(data.searchableText) ?? text(data.title);
      if (!vsku || !/^\d{5,20}$/.test(vsku) || !value || value.length > 100) continue;
      const key = aspectName + ':' + vsku;
      if (variantsSeen.has(key)) continue;
      variantsSeen.add(key);
      variants.push({aspect:aspectName,sku:vsku,value,price:numeric(entry.price),
        available:entry.availability === 'inStock' ? true : entry.availability === 'outOfStock' ? false : null,
        selected: entry.active === true,
        priceBasis:'unknown',observedAt:now.toISOString(),currency:/^[A-Z]{3}$/.test(str(entry.currency)??'')?str(entry.currency):null,
      });
    }
  }
  const deliveries = extractDelivery(doc);
  const customsPayment = extractOzonCustomsPayment(doc, url);
  const productCounts = extractProductCounts(doc);
  const factors = arr(seller.trustFactors).map(obj);
  const tenureFactor = factors.find(f => /на ozon|на озон|на площадке|срок работы/i.test(text(f.title) ?? ''));
  const tenurePattern = /(?:\b\d{1,4}\s*(?:год[а-я]*|лет|месяц[а-я]*|дн[а-я]*|years?|months?|days?)|\b(?:19|20)\d{2}\b)/i;
  const tenureCandidate = text(tenureFactor?.badge) ?? text(tenureFactor?.title);
  const sellerRoot = doc.querySelector('[data-widget="webCurrentSeller"]');
  const tenureText = sellerRoot?.textContent?.match(/(?:на (?:ozon|озон)|на площадке)\s*[:–—]?\s*[^.\n]{1,60}/i)?.[0] ?? null;
  const canonical = cleanUrl(p.url, url);
  const breadcrumbs = parseOzonBreadcrumbs(doc, url);
  const compositionSpec = [...specs.entries()].find(([k]) => /^(?:(?:полный )?состав(?:\s*\(inci\))?|ингредиенты|ingredients|composition|inci)$/i.test(compact(k).replace(/[:：]$/,'')));
  const brandSpec = [...specs.entries()].find(([k]) => /^(бренд|brand)$/i.test(compact(k)));
  const brandWidget = widget(doc,'webBrand');
  const brandRoot = doc.querySelector('[data-widget="webBrand"] a[href*="/brand/"]');
  return {
    sku, title, url: canonical && ozonSku(canonical) === sku ? canonical : cleanUrl(url.href, url)!, capturedAt: now.toISOString(),parserVersion:OZON_PARSER_VERSION,
    couponTerms: extractOzonCoupons(doc),
    images: extractOzonImages(doc,p.image,widget(doc,'webGallery'),sku),
    detailsStatus: ozonDetailsState(doc,url),
    currency: str(offer.priceCurrency) ?? (/₽|\bRUB\b|руб\.?/i.test([str(pr.cardPrice),str(pr.price),visibleRegular,visibleCard?.[1]].filter(Boolean).join(' ')) ? 'RUB' : null),
    cardPrice: pick('cardPrice',[numeric(pr.cardPrice),'state:webPrice'],[numeric(visibleCard?.[1]),'dom:webPrice']), cardPriceLabel: str(obj(pr.lexemes).withOzonCard) ?? str(visibleCard?.[2]),
    price: pick('price',[numeric(pr.price),'state:webPrice'],[numeric(visibleRegular),'dom:webPrice'],[numeric(offer.price),'jsonld:offer']), originalPrice:pick('originalPrice',[numeric(pr.originalPrice),'state:webPrice']),
    available: typeof pr.isAvailable === 'boolean' ? pr.isAvailable : str(offer.availability)?.endsWith('/InStock') ? true : str(offer.availability)?.endsWith('/OutOfStock') ? false : null,
    rating:pick('rating',[rating(aggregate.ratingValue),'jsonld:aggregateRating'],[rating(score.totalScore),'state:webReviewProductScore'],[rating(visibleScore?.[1]),'widget:webSingleProductScore']),
    reviewCount:pick('reviewCount',[count(aggregate.reviewCount),'jsonld:aggregateRating'],[count(score.reviewsCount),'state:webReviewProductScore'],[count(visibleScore?.[2]),'widget:webSingleProductScore']),
    reviewCountScope:'unknown',
    ...(invalidSellerLink?{sellerIdentityIssue:'NON_SELLER_LINK' as const}:{}),
    brand:pick('brand',[str(obj(p.brand).name)??str(p.brand),'jsonld:brand'],[rich(obj(obj(brandWidget.content).title).text),'state:webBrand'],[str(brandRoot?.textContent),'dom:webBrand'],[brandSpec?[...brandSpec[1]][0]??null:null,'characteristic:brand']),
    description, composition: composition ?? pick('composition',[compositionSpec ? [...compositionSpec[1]].join(', ') : null,'characteristic:composition']),
    fieldEvidence,
    characteristics: [...specs].map(([name, values]) => ({ name, values: [...values] })),
    variants,
    alternativeOffersCount: count(widget(doc, 'webBestSeller').count),
    ...productCounts,
    deliveries, customsPayment,
    globalDelivery: deliveries.some(d => d.global === true) || !!customsPayment ? true : null,
    breadcrumbs, categoryPath: breadcrumbs.map(crumb => crumb.name),
    seller: sellerName ? {
      name: sellerName, url: sellerUrl,
      ...(express?{sellerType:'platform_storefront' as const,storefrontUrl:expressLink,identityEvidence:'current-seller-express' as const}:{}),
      sellerId: sellerId == null ? null : /^\d+$/.test(String(sellerId)) ? String(sellerId) : null,
      subscribersCount: sellerDetails.subscribersCount ?? null,
      subscribersText: sellerDetails.subscribersText ?? subscriberLabel,
      rating: rating(text(obj(seller.rating).title)),
      orders: sellerDetails.orders ?? text(factors.find(f => /^(заказы|заказов|orders)$/i.test(text(f.title) ?? ''))?.badge),
      tenure: sellerDetails.tenure ?? (tenureCandidate && tenurePattern.test(tenureCandidate) ? tenureCandidate : tenureText && tenurePattern.test(tenureText) ? tenureText : null),
      premium: sellerDetails.premium ?? null,
      premiumDescription: sellerDetails.premiumDescription ?? null,
      ordersCount: sellerDetails.ordersCount ?? null,
      reviewCount: sellerDetails.reviewCount ?? null,
      reviewCountText: sellerDetails.reviewCountText ?? null,
      productAverageRating: sellerDetails.productAverageRating ?? null,
    } : null,
  };
}

export function missingFields(p: OzonProduct): string[] {
  return [
    p.cardPrice === null && 'cardPrice', p.price === null && 'price', p.rating === null && 'rating',
    p.reviewCount === null && 'reviewCount', !p.description && 'description', !p.composition && 'composition',
    !p.characteristics.length && 'characteristics', !p.breadcrumbs?.length && 'breadcrumbs',
    !p.images?.length && 'images', !p.brand && 'brand', !p.couponTerms?.length && 'couponTerms',
    p.originalPrice == null && 'originalPrice', p.available == null && 'available', !p.variants?.length && 'variants', !p.currency && 'currency',
    !p.seller?.name && 'seller', p.seller?.rating == null && 'seller.rating', !p.seller?.tenure && 'seller.tenure',
    !p.seller?.orders && 'seller.orders', p.seller?.premium == null && 'seller.premium',
    p.seller?.reviewCount == null && 'seller.reviewCount', p.seller?.productAverageRating == null && 'seller.productAverageRating',
    !p.deliveries?.length && 'deliveries', p.globalDelivery == null && 'globalDelivery',
    p.alternativeOffersCount == null && 'alternativeOffersCount', p.customsPayment == null && 'customsPayment',
    !p.seller?.premiumDescription && 'seller.premiumDescription', !p.seller?.sellerId && 'seller.sellerId', !p.seller?.url && 'seller.url',
    p.purchasesCount == null && 'purchasesCount', p.questionsCount == null && 'questionsCount',
  ].filter((v): v is string => typeof v === 'string');
}

/** Keep enrichment already read, but update current offer and snapshot time. Never combine different sellers. */
export function mergeOzonProduct(old: OzonProduct | undefined, next: OzonProduct): OzonProduct {
  if (!old || old.sku !== next.sku || next.sellerIdentityIssue ||
    (old.seller?.sellerId && next.seller?.sellerId && old.seller.sellerId!==next.seller.sellerId)||
    (old.seller?.url && next.seller?.url && old.seller.url!==next.seller.url)||
    (old.seller?.name && next.seller?.name && old.seller.name !== next.seller.name)) return next;
  const specs = new Map(old.characteristics.map(c => [c.name, c]));
  next.characteristics.forEach(c => {const prior=specs.get(c.name);specs.set(c.name,prior?{name:c.name,values:[...new Set([...prior.values,...c.values])]}:c);});
  const seller = next.seller && old.seller?.name === next.seller.name
    ? {
      ...old.seller,
      ...Object.fromEntries(Object.entries(next.seller).filter(([, value]) => value !== null && value !== undefined && value !== '')),
    } as OzonSeller : next.seller ?? old.seller;
  const result:OzonProduct = {
    ...next,
    description: old.description&&next.description&&old.description.startsWith(next.description)?old.description:next.description ?? old.description,
    composition: old.composition&&next.composition&&old.composition.startsWith(next.composition)?old.composition:next.composition ?? old.composition,
    brand: next.brand ?? old.brand,
    images: next.images||old.images?[...new Set([...(next.images??[]),...(old.images??[])])]:undefined,
    // Do not downgrade a previously observed lower section on a later brief read.
    detailsStatus: old.detailsStatus === 'observed' ? 'observed' : next.detailsStatus ?? old.detailsStatus,
    detailSource: next.detailsStatus === 'observed' ? next.detailSource : old.detailsStatus === 'observed' ? old.detailSource : next.detailSource ?? old.detailSource,
    enrichmentWarning: next.detailsStatus === 'observed' || old.detailsStatus === 'observed' ? undefined : next.enrichmentWarning ?? old.enrichmentWarning,
    characteristics: [...specs.values()],
    variants: next.variants?.length ? next.variants : old.variants,
    alternativeOffersCount: next.alternativeOffersCount ?? old.alternativeOffersCount,
    breadcrumbs: next.breadcrumbs?.length ? next.breadcrumbs : old.breadcrumbs,
    categoryPath: next.categoryPath?.length ? next.categoryPath : old.categoryPath,
    captureSource: next.captureSource ?? old.captureSource,
    deliveries: next.deliveries?.length ? next.deliveries : old.deliveries,
    globalDelivery: next.globalDelivery ?? old.globalDelivery,
    // Never reuse a previous Ozon customs quote after an offer price change.
    customsPayment: next.customsPayment ?? (next.price === old.price ? old.customsPayment : null),
    purchasesCount: next.purchasesCount ?? old.purchasesCount,
    questionsCount: next.questionsCount ?? old.questionsCount,
    seller,
  };
  const evidence:NonNullable<OzonProduct['fieldEvidence']>={};
  for(const key of new Set([...Object.keys(old.fieldEvidence??{}),...Object.keys(next.fieldEvidence??{})])){
    const value=fieldValue(result,key);if(!filled(value))continue;
    if(value===fieldValue(next,key)&&next.fieldEvidence?.[key])evidence[key]=next.fieldEvidence[key]!;
    else if(value===fieldValue(old,key)&&old.fieldEvidence?.[key])evidence[key]=old.fieldEvidence[key]!;
  }
  result.fieldEvidence=Object.keys(evidence).length?evidence:undefined;
  return result;
}

/** Stable content identity for watcher and storage deduplication. Repeated
 * unchanged observations must not rewrite a large recording for timestamps. */
export function ozonSnapshotFingerprint(p:OzonProduct):string{
  const {capturedAt,fieldEvidence,variants,...rest}=p;
  const evidence=fieldEvidence&&Object.keys(fieldEvidence).length?Object.fromEntries(Object.keys(fieldEvidence).sort().map(key=>[key,fieldEvidence[key]?.source])):undefined;
  const fields={...rest,fieldEvidence:evidence,variants:variants?.map(({observedAt,...v})=>v)};
  return JSON.stringify(Object.fromEntries(Object.entries(fields).sort(([a],[b])=>a.localeCompare(b))));
}

/** A merchant is referenced once in exports, not duplicated in every product. */
function sellerKey(s: OzonSeller): string {
  if(s.sellerId)return 'seller-id:'+s.sellerId;
  if(s.sellerType==='platform_storefront'&&s.storefrontUrl&&s.identityEvidence==='current-seller-express')return 'platform:'+s.storefrontUrl;
  // Only an actual public profile URL proves the identity of a URL-only observation.
  return s.url ? 'url:' + s.url : 'unverified';
}
function sellerIndex(products: readonly OzonProduct[], profiles: readonly OzonSeller[] = []): { idFor: (s: OzonSeller) => string; sellers: Map<string,OzonSeller> } {
  const all = [...products.map(p => p.seller).filter((s): s is OzonSeller => !!s), ...profiles];
  const idsByUrl=new Map<string,Set<string>>();
  for(const s of all)if(s.url&&s.sellerId){const ids=idsByUrl.get(s.url)??new Set<string>();ids.add(s.sellerId);idsByUrl.set(s.url,ids);}
  // Join a verified public profile to a URL-only observation only when the
  // exact same profile URL maps to one ID. Never join by display name.
  const unknown=new Map<OzonSeller,string>();
  products.forEach((p,index)=>{if(p.seller&&sellerKey(p.seller)==='unverified'&&!unknown.has(p.seller))unknown.set(p.seller,'observation:product:'+p.sku+':'+index);});
  profiles.forEach((s,index)=>{if(sellerKey(s)==='unverified'&&!unknown.has(s))unknown.set(s,'observation:profile:'+index);});
  const idFor = (s: OzonSeller) => {
    if(s.sellerId)return sellerKey(s);
    const ids=s.url?idsByUrl.get(s.url):undefined;
    return ids?.size===1?'seller-id:'+[...ids][0]!:unknown.get(s)??sellerKey(s);
  };
  const sellers = new Map<string, OzonSeller>();
  for (const seller of all) {
    const id = idFor(seller);
    const previous = sellers.get(id);
    sellers.set(id, previous && !id.startsWith('observation:') ? {
      ...previous,
      ...Object.fromEntries(Object.entries(seller).filter(([,v]) => v !== null && v !== undefined && v !== '')),
    } as OzonSeller : previous??seller);
  }
  return { idFor, sellers };
}
export interface OzonExportCollection {discovered:number|null;attempted:number|null;failed:number|null;pending:number;active:boolean;listingEnabled:boolean;paused:boolean;scope:'observed-listings-and-open-cards';recordingScope?:'listing'|'cards';sessionId?:string;startedAt?:string;stoppedAt?:string|null;failedSkus?:string[];pendingSkus?:string[];lastError?:string|null}
/** Completeness of this export, not of all pages or offers on the marketplace. */
function exportCoverage(products:readonly OzonProduct[],rate:CustomsRate|null){
  const fields:Record<string,{filled:number;missing:number}>={};
  const keys=[...Object.keys(OZON_FIELDS),'seller'];
  for(const key of keys)fields[key]={filled:0,missing:0};
  for(const product of products){
    const row={...product,pricing:productPricing(product,rate)};
    for(const key of keys){const count=fields[key]!;if(filled(fieldValue(row,key)))count.filled++;else count.missing++;}
  }
  return {total:products.length,lowerSectionsObserved:products.filter(p=>p.detailsStatus==='observed').length,deferred:products.filter(p=>p.detailsStatus==='deferred').length,unconfirmed:products.filter(p=>!p.detailsStatus||p.detailsStatus==='unconfirmed').length,withEnrichmentWarning:products.filter(p=>p.enrichmentWarning).length,fields};
}
/** Differences are signals for review, not proof of a parsing error or a discount. */
function variantAndReviewAudit(products:readonly OzonProduct[]){
  const bySku=new Map(products.map(p=>[p.sku,p]));
  const variantSkus=new Set<string>(),differences:{parentSku:string;variantSku:string;variantPrice:number;regularPrice:number;cardPrice:number|null;basis:'unknown';observedAt:string|null;productObservedAt:string}[]=[];
  const groups=new Map<string,{count:number;skus:Set<string>}>();let entries=0;
  for(const p of products){
    if(p.reviewCount!=null&&p.reviewCount>0&&p.rating!=null){const key=p.rating+':'+p.reviewCount;const group=groups.get(key)??{count:p.reviewCount,skus:new Set<string>()};group.skus.add(p.sku);groups.set(key,group);}
    for(const v of p.variants??[]){entries++;variantSkus.add(v.sku);const target=bySku.get(v.sku);
      if(target&&v.price!=null&&target.price!=null&&v.price!==target.price&&v.price!==target.cardPrice)differences.push({parentSku:p.sku,variantSku:v.sku,variantPrice:v.price,regularPrice:target.price,cardPrice:target.cardPrice,basis:'unknown',observedAt:v.observedAt??null,productObservedAt:target.capturedAt});
    }
  }
  return {variantEntries:entries,uniqueVariantSkus:variantSkus.size,variantSkusWithoutOwnRecord:[...variantSkus].filter(id=>!bySku.has(id)).length,unresolvedVariantPriceDifferences:differences,
    possibleSharedReviewCounters:[...groups.values()].filter(g=>g.skus.size>1).map(({count,skus})=>({count,skus:[...skus],scope:'unknown'})),
    interpretation:'signals only; payment basis, variant coverage and review scope are not established'};
}
function ozonJsonSpec(products:OzonProduct[],profiles:readonly OzonSeller[],rate:CustomsRate|null,collection?:OzonExportCollection){
  const registry=sellerIndex(products,profiles);
  return {header:{
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      parserVersion:products.length>0&&products.every(p=>p.parserVersion&&p.parserVersion===products[0]?.parserVersion)?products[0]?.parserVersion:null,
      parserVersions:[...new Set(products.flatMap(p=>p.parserVersion?[p.parserVersion]:[]))],
      unknownParserVersionCount:products.filter(p=>!p.parserVersion).length,
      coverage: exportCoverage(products,rate),
      consistency:{...variantAndReviewAudit(products),availabilityDistribution:{available:products.filter(p=>p.available===true).length,unavailable:products.filter(p=>p.available===false).length,unknown:products.filter(p=>p.available==null).length}},
      ...(collection?{collection:{...collection,expectedCount:null,collectedCount:products.length,failedCount:collection.failedSkus?new Set(collection.failedSkus).size:null,skippedCount:null,finishedAt:collection.stoppedAt??null,status:collection.paused?'paused':collection.active?'collecting':collection.pending>0||(collection.failed??0)>0?'stopped_incomplete':'stopped',sources:[...new Set(products.flatMap(p=>p.captureSource?[p.captureSource.listingUrl]:[]))],productsWithoutListingSource:products.filter(p=>!p.captureSource).length,observedQueueState:collection.paused?'paused':collection.active?'active':collection.pending>0||(collection.failed??0)>0?'incomplete':collection.failed==null?'unknown':'drained',fullCatalogCoverage:'unknown'}}:{}),
      sellers: [...registry.sellers].map(([id,seller]) => ({ id, ...seller,identityBasis:id.startsWith('seller-id:')?'id':id.startsWith('url:')?'url':id.startsWith('platform:')?'platform_storefront':'name_unverified' })),
    },rows:products,project:(product:OzonProduct)=>{
        const p=withCommerceQuality({...product,pricing:productPricing(product,rate)},OZON_FIELDS,product.detailsStatus==='deferred');
        const { seller, ...data } = p;
        return {...data, reviewCountScope:p.reviewCountScope??'unknown',collectionOrigin:p.captureSource?.kind==='listing'?'listing':p.detailSource==='rendered'?'product':'unknown', sellerId: seller ? registry.idFor(seller) : null, missingFields:[...new Set([...missingFields(p),...Object.entries(p.dataQuality.fieldStates).filter(([,s])=>s!=='present').map(([key])=>key),...(collection?.recordingScope==='listing'&&!p.captureSource?['captureSource']:[])])] };
    }};
}
export function formatOzonProductsFile(products:OzonProduct[],format:OzonFormat,profiles:readonly OzonSeller[]=[],rate:CustomsRate|null=null,collection?:OzonExportCollection):string|Promise<Blob>{
  return format==='json'?buildJsonCollectionBlob(ozonJsonSpec(products,profiles,rate,collection)):formatOzonProducts(products,format,profiles,rate,collection);
}
export function formatOzonProducts(products: OzonProduct[], format: OzonFormat, profiles: readonly OzonSeller[] = [],rate:CustomsRate|null=null,collection?:OzonExportCollection): string {
  if(format==='json')return formatJsonCollection(ozonJsonSpec(products,profiles,rate,collection));
  const registry = sellerIndex(products, profiles);
  const money = (v: number | null, currency: string | null) => v === null ? '—' :
    v.toLocaleString('ru-RU') + (currency === 'RUB' ? ' ₽' : currency ? ' ' + currency : '');
  const esc = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/[\\*_\u0060\[\]<>|]/g, '\\$&');
  const value = (v: unknown) => v === null || v === undefined ? '—' : String(v);
  const sellerSection = [...registry.sellers].map(([id,s]) => [
    '### ' + esc(s.name ?? 'Неизвестный магазин'), '',
    '- ID продавца: ' + esc(id),
    '- URL: ' + esc(s.url ?? '—'),
    ...(s.storefrontUrl?['- Витрина платформы: '+esc(s.storefrontUrl)]:[]),
    '- Premium: ' + (s.premium === null || s.premium === undefined ? '—' : s.premium ? 'да' : 'нет'),
    '- Статус магазина: ' + esc(s.premiumDescription ?? '—'),
    '- Рейтинг продавца: ' + value(s.rating),
    '- ID магазина Ozon: ' + esc(s.sellerId ?? '—'),
    '- Подписчиков: ' + esc(s.subscribersText ?? '—'),
    '- Заказов: ' + esc(s.orders ?? '—'),
    '- Заказов (число): ' + value(s.ordersCount),
    '- Работает с Ozon: ' + esc(s.tenure ?? '—'),
    '- Средняя оценка товаров продавца: ' + value(s.productAverageRating),
    '- Отзывов о магазине: ' + esc(s.reviewCountText ?? '—'),
    '- Отзывов о магазине (число): ' + value(s.reviewCount),
    '- Проверенные бренды магазина: ' + esc(s.verifiedBrands === null || s.verifiedBrands === undefined ? '—' : s.verifiedBrands.join(', ') || 'не указаны'),
  ].join('\n')).join('\n\n');
  const productSection = products.map(p => [
    '### ' + esc(p.title), '',
    '- Артикул: ' + p.sku, '- URL: ' + p.url, '- Собрано: ' + p.capturedAt,
    '- **'+pricingText(productPricing(p,rate)).label+': '+pricingText(productPricing(p,rate)).amount+'** · '+pricingText(productPricing(p,rate)).payment+' · '+pricingText(productPricing(p,rate)).duty,
    '- Льготная цена (' + esc(p.cardPriceLabel ?? 'условие не указано') + '): ' + money(p.cardPrice, p.currency),
    '- Обычная цена: ' + money(p.price, p.currency), '- Старая цена: ' + money(p.originalPrice, p.currency),
    '- Доплата за таможенный платёж (оценка Ozon): ' + (p.customsPayment ? money(p.customsPayment.amountRub, 'RUB') : 'не показана'),
    ...(p.customsPayment?.detailsUrl ? ['- Информация о платеже: ' + p.customsPayment.detailsUrl] : []),
    '- Наличие: ' + (p.available === null ? '—' : p.available ? 'да' : 'нет'),
    '- Оценка товара: ' + value(p.rating) + '; отображаемый счётчик отзывов: ' + value(p.reviewCount) + ' (охват SKU/группы не подтверждён)',
    '- Купили товар: ' + value(p.purchasesCount),
    '- Вопросов о товаре: ' + value(p.questionsCount),
    '- Бренд: ' + esc(p.brand ?? '—'),
    '- Нижние разделы карточки: ' + (p.detailsStatus==='observed'?'прочитаны':p.detailsStatus==='deferred'?'не загружены полностью':'не подтверждены'),
    ...(p.enrichmentWarning ? ['- Предупреждение: ' + p.enrichmentWarning] : []),
    ...(p.images?.length ? ['- Изображения:', ...p.images.map(url=>'  - '+url)] : []),
    ...(p.couponTerms?.length ? ['- Условия купонов:', ...p.couponTerms.map(v=>'  - '+esc(v))] : []),
    '- Альтернативных предложений: ' + value(p.alternativeOffersCount),
    ...(p.variants?.length ? ['- Варианты:', ...p.variants.map(v => '  ' + esc(v.aspect) + ': ' + esc(v.value) + ' (SKU ' + v.sku + (v.selected ? ', выбран' : '') + ')')] : []),
    '- Категории: ' + esc((p.categoryPath?.length ? p.categoryPath : p.breadcrumbs?.map(c => c.name) ?? []).join(' → ') || '—'),
    ...(p.breadcrumbs?.length ? ['- Навигация:', ...p.breadcrumbs.map(c => '  ' + c.position + '. [' + esc(c.name) + '](' + c.url + ')' + (c.kind === 'filter' ? ' (фильтр)' : ''))] : []),
    ...(p.captureSource ? ['- Собрано из выдачи: ' + p.captureSource.listingType + ', позиция ' + p.captureSource.position, '- URL выдачи: ' + p.captureSource.listingUrl] : []),
    '- Продавец (ID в разделе выше): ' + esc(p.seller ? registry.idFor(p.seller) : '—'),
    '- Международная доставка: ' + (p.globalDelivery === true ? 'да' : p.globalDelivery === false ? 'нет' : 'не установлено'),
    '', '#### Доставка', '',
    ...(p.deliveries?.length ? p.deliveries.map(d => '- ' + esc(d.method ?? 'Способ не указан') +
      '; срок: ' + esc(d.etaText ?? '—') + '; стоимость: ' + esc(d.costText ?? '—') +
      (d.global === true ? '; Ozon Global / из-за рубежа' : '')) :
      ['- Данные о доставке не найдены в доступном HTML']),
    '', '#### Описание', '', p.description ?? 'Нет данных',
    '', '#### Состав', '', p.composition ?? 'Нет данных',
    '', '#### Характеристики', '', ...p.characteristics.map(x => '- ' + esc(x.name) + ': ' + esc(x.values.join(', '))),
    '', 'Недоступные поля: ' + (missingFields(p).join(', ') || 'нет'),
    ...withCommerceQuality({...p,pricing:productPricing(p,rate)},OZON_FIELDS,p.detailsStatus==='deferred').dataQuality.warnings.map(w=>'- Проверка данных: '+w.code+' ('+w.fields.join(', ')+')'),
  ].join('\n')).join('\n\n---\n\n');
  return ['# Ozon — экспорт товаров', '',
    'Сведения о доставке являются снимком страницы: срок и стоимость могут различаться в зависимости от региона и сессии.',
    ...(collection?['',`Обнаружено в наблюдавшихся выдачах: ${collection.discovered??'неизвестно'}; попыток: ${collection.attempted??'неизвестно'}; ошибок: ${collection.failed??'неизвестно'}; незавершённых задач: ${collection.pending}. Полнота всех страниц не подтверждается.`]:[]),
    '', '## Продавцы (' + registry.sellers.size + ')', '', sellerSection || 'Нет данных', '',
    '## Товары (' + products.length + ')', '', productSection].join('\n') + '\n';
}
