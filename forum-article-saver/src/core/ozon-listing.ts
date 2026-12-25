import { isOzonUrl, ozonSku } from './ozon';

/** Only deliberate search/category/seller results qualify; homepage recommendations do not. */
export type OzonListingType = 'search' | 'category' | 'seller';
export interface OzonListingCandidate {
  sku: string;
  url: string;
  position: number;
  passId?:string;
}
export interface OzonListingScan {
  type: OzonListingType | null;
  foundResults: boolean;
  candidates: OzonListingCandidate[];
}

/** Never store login/session/location query parameters in exported listing provenance. */
export function safeOzonListingUrl(value: string | URL, allowEligible = false): string | null {
  const type = ozonListingType(value) ?? (allowEligible && isEligibleOzonListingPath(value) ? 'category' : null);
  if (!type) return null;
  const u = new URL(String(value));
  const params = new URLSearchParams();
  if (type === 'search') {
    const term = u.searchParams.get('text');
    if (term) params.set('text', term.slice(0, 200));
  }
  // Retain only non-identifying catalog filters so separate filtered result sets
  // are not conflated. Ozon uses currency_price, keys<facet> and areause_<facet> numeric IDs.
  for (const [key, value] of u.searchParams) {
    if (key === 'currency_price' && /^\d+(?:\.\d+)?;\d+(?:\.\d+)?$/.test(value)) {
      params.set(key, value);
    } else if (/^(?:keys|areause_)[a-z0-9_]{1,48}$/i.test(key) && /^\d{1,12}(?:[;,]\d{1,12})*$/.test(value)) {
      params.set(key, value);
    }
  }
  const page = u.searchParams.get('page');
  if (page && /^\d{1,4}$/.test(page)) params.set('page', page);
  u.search = params.toString();
  u.hash = '';
  return u.href;
}

const NON_LISTING_PATHS = /^\/(?:$|product\/|search\/.+|category\/?$|brand\/?$|highlight\/?$|collection\/?$|landing\/?$|promo\/?$|action\/?$|special\/?$|cart(?:\/|$)|gocheckout(?:\/|$)|checkout(?:\/|$)|my\/(?:main|orderlist|settings|messages|reviews)(?:\/|$)|info(?:\/|$)|help(?:\/|$)|reviews(?:\/|$)|about(?:\/|$))/i;

export function isEligibleOzonListingPath(value: string | URL | undefined): boolean {
  if (!isOzonUrl(value)) return false;
  const pathname = new URL(String(value)).pathname;
  if (NON_LISTING_PATHS.test(pathname)) return false;
  if (/^\/seller\/[a-z0-9][a-z0-9-]*\/(?:info|reviews|about)(?:\/|$)/i.test(pathname)) return false;
  return true;
}

export function ozonListingType(value: string | URL | undefined): OzonListingType | null {
  if (!isOzonUrl(value)) return null;
  const pathname = new URL(String(value)).pathname;
  if (/^\/search\/?$/.test(pathname)) return 'search';
  if (/^\/(?:category|brand|highlight|collection|landing|promo|action|special|top)\/[a-z0-9][a-z0-9-]+(?:\/[a-z0-9][a-z0-9-]+)*\/?$/i.test(pathname)) return 'category';
  if (/^\/(?:bestsellers|new|my\/favorites)(?:\/[a-z0-9][a-z0-9-]+)*\/?$/i.test(pathname)) return 'category';
  if (/^\/seller\/[a-z0-9][a-z0-9-]*(?:\/(?!(?:info|reviews|about)(?:\/|$))[a-z0-9][a-z0-9-]*)*\/?$/i.test(pathname)) return 'seller';
  return null;
}

/**
 * Query explicit primary-result widgets first, excluding recommendations,
 * carousels and browsing history. Supports search, categories, brands,
 * sellers, highlights/promos and universal Ozon catalog pages.
 */
const RESULT_ROOTS = [
  '[data-widget="searchResultsV2"]',
  // Ozon category and highlight pages render primary catalogs as tileGridDesktop / infiniteVirtualPaginator.
  '[data-widget="tileGridDesktop"]',
  '[data-widget="catalogResults"]',
  '[data-widget="catalogResultsV2"]',
  '[data-widget="sellerProducts"]',
  '[data-widget="sellerProductsV2"]',
  '[data-widget="infiniteVirtualPaginator"]',
  '.widget-search-result-container',
].join(', ');
const PRODUCT_LINK = 'a[href*="/product/"]';
const EXCLUDED = [
  '[data-widget*="recommend" i]',
  '[data-widget*="suggest" i]',
  '[data-widget*="carousel" i]',
  '[data-widget*="banner" i]',
  '[data-widget*="viewed" i]',
  '[data-widget*="recent" i]',
  '[data-widget*="history" i]',
  '[data-widget*="related" i]',
  '[data-widget*="similar" i]',
  '[data-widget*="crosssell" i]',
  '[data-widget*="upsell" i]',
  '[data-widget*="tileScroll" i]',
  '[data-widget="webPdpGrid"]',
  '[data-widget="webListReviews"]',
  '[data-widget="webReviewTabs"]',
  '[class*="recommend" i]',
  '[class*="carousel" i]',
  '[class*="recently-viewed" i]',
  '[class*="recentlyViewed" i]',
].join(', ');
const secondaryTitle = /^(?:вы (?:недавно )?смотрели|вы просматривали|недавно (?:просмотренные|смотрели)(?: товары)?|история просмотров|просмотренные товары|рекомендуем(?: также| вам)?|рекомендации(?: для вас)?|подобрали для вас|для вас|вам (?:также )?может понравиться|вам понравится|похожие товары|похожие предложения|с этим товаром покупают|покупают вместе|часто покупают вместе|другие товары продавца|другие предложения|recently viewed(?: products)?|you (?:recently )?viewed|recommended(?: for you)?|you may also like|similar (?:products|items)|frequently bought together)(?:\s*[:.!…]|\s+все)?$/i;
const heading = (el:Element):boolean=>{
  if(el.querySelector(PRODUCT_LINK))return false;
  const text=(el.textContent??'').replace(/\s+/g,' ').trim();
  return text.length<=100&&secondaryTitle.test(text);
};
/** tileGridDesktop is reused for recommendations and browsing history.
 * Widget names alone are not sufficient: inspect short section headings,
 * including real Ozon title wrappers (plain divs) and sibling text widgets.
 * Do not interpret product titles or the search term as section headings. */
function secondarySection(el:Element):boolean{
  if(el.matches(EXCLUDED))return true;
  if(el.matches('.tile-root')||el.matches(PRODUCT_LINK))return false;
  for(const child of Array.from(el.children).slice(0,8)){
    if(child.matches(PRODUCT_LINK)||child.matches('.tile-root')||child.querySelector(PRODUCT_LINK))break;
    if(heading(child))return true;
  }
  let previous=el.previousElementSibling;
  for(let i=0;previous&&i<3;i++,previous=previous.previousElementSibling){
    if(previous.matches(PRODUCT_LINK)||previous.matches('.tile-root')||previous.querySelector(PRODUCT_LINK))break;
    if(heading(previous))return true;
    if((previous.textContent??'').trim())break;
  }
  return false;
}
function productLink(link:Element,pageUrl:URL):{sku:string;url:string}|null{
  if(link.closest(EXCLUDED))return null;
  try{
    const u=new URL(link.getAttribute('href')??'',pageUrl);
    const sku=ozonSku(u);
    if(!sku||u.origin!==pageUrl.origin||u.username||u.password||u.port)return null;
    u.search='';u.hash='';
    return {sku,url:u.href};
  }catch{return null;}
}

/** Scan loaded primary results only. Ads genuinely present as product tiles in
 * the main result list are results too; independent banners/carousels are not.
 * No title/keyword filtering: the marketplace itself defines the result set. */
export function scanOzonListing(doc: Document, pageUrl: URL, max = 160, accepted?: ReadonlySet<string>, onCandidate?:(candidate:OzonListingCandidate,tile:Element|null)=>void): OzonListingScan {
  const knownType = ozonListingType(pageUrl);
  const eligible = knownType != null || isEligibleOzonListingPath(pageUrl);
  const limit = Math.max(0, Math.min(10000, Number.isFinite(max) ? Math.floor(max) : 0));
  if (!eligible) return { type: null, foundResults: false, candidates: [] };
  const type: OzonListingType = knownType ?? 'category';
  const secondaryCache=new WeakMap<Element,boolean>();
  const isSecondary=(el:Element):boolean=>{
    const cached=secondaryCache.get(el);if(cached!==undefined)return cached;
    const value=secondarySection(el);secondaryCache.set(el,value);return value;
  };
  const excluded=(el:Element):boolean=>{
    if(el.closest(EXCLUDED))return true;
    for(let ancestor:Element|null=el;ancestor&&ancestor!==doc.body&&ancestor!==doc.documentElement;ancestor=ancestor.parentElement){
      if(isSecondary(ancestor))return true;
    }
    return false;
  };
  let roots = [...doc.querySelectorAll(RESULT_ROOTS)].filter(root=>!excluded(root));
  // Universal fallback: if Ozon renames the catalog widget on a new promo/landing page,
  // detect repeated product tiles (.tile-root) inside the page content outside excluded sections.
  if (!roots.length) {
    const tiles = [...doc.querySelectorAll('.tile-root')].filter(t => !excluded(t) && !!t.querySelector(PRODUCT_LINK));
    if (tiles.length >= 2) {
      const parent = tiles[0]!.parentElement;
      roots = parent ? [parent] : tiles;
    }
  }
  if (!roots.length) return { type: knownType, foundResults: false, candidates: [] };
  if (!limit) return { type, foundResults: true, candidates: [] };
  const allowedRoots=new Set(roots);
  const candidates: OzonListingCandidate[] = [];
  const seen = new Set<string>();
  const seenTiles=new Set<Element>();
  for (const root of roots) {
    for (const link of root.querySelectorAll(PRODUCT_LINK)) {
      const nearestWidget = link.closest(RESULT_ROOTS);
      if (nearestWidget && nearestWidget !== root && allowedRoots.has(nearestWidget)) continue;
      if (nearestWidget && !allowedRoots.has(nearestWidget)) continue;
      if (excluded(link)) continue;
      const tile=link.closest('.tile-root');
      if(tile&&seenTiles.has(tile))continue;
      const candidate=productLink(link,pageUrl);
      if(!candidate)continue;
      if(tile)seenTiles.add(tile);
      if(seen.has(candidate.sku))continue;
      if(seen.size>=10000)return {type,foundResults:true,candidates};
      seen.add(candidate.sku);
      if(accepted?.has(candidate.sku))continue;
      const row={...candidate,position:seen.size};
      candidates.push(row);onCandidate?.(row,tile);
      if(candidates.length>=limit)return {type,foundResults:true,candidates};
    }
  }
  if (!knownType && !candidates.length) return { type: null, foundResults: false, candidates: [] };
  return { type, foundResults: true, candidates };
}

/** Retain observed rows until the durable background queue acknowledges them.
 * A virtualized grid may remove a tile before a bounded batch is admitted. */
export const validListingPass=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export class OzonListingBuffer{
  private readonly passId=crypto.randomUUID();
  private readonly pending=new Map<string,OzonListingCandidate>();
  private readonly observed=new Set<string>();
  get size(){return this.observed.size;}
  get waiting(){return this.pending.size;}
  known():ReadonlySet<string>{return this.observed;}
  observe(candidates:readonly OzonListingCandidate[]){
    for(const c of candidates){
      if(this.size>=10000)break;
      if(this.observed.has(c.sku))continue;
      this.pending.set(c.sku,{...c,position:this.size+1,passId:this.passId});
      this.observed.add(c.sku);
    }
  }
  batch(limit:number){
    const rows:OzonListingCandidate[]=[];
    for(const candidate of this.pending.values()){
      if(rows.length>=limit)break;
      rows.push(candidate);
    }
    return rows;
  }
  acknowledge(skus:readonly string[]){
    for(const sku of skus)this.pending.delete(sku);
  }
}

/** Deliver a snapshot in bounded waves. Discovery may keep appending rows
 * while acknowledgements are pending. New observations stay in the buffer
 * for the next delivery; an incomplete acknowledgement triggers backoff
 * in the caller instead of flooding a full or unavailable durable queue. */
export async function admitOzonListingBuffer(
  buffer:OzonListingBuffer,batchSize:number,
  send:(rows:OzonListingCandidate[])=>Promise<readonly string[]>,
  current:()=>boolean,
):Promise<void>{
  const size=Math.max(1,Math.min(512,Math.floor(batchSize)||1));
  const pending=buffer.batch(10000);
  for(let offset=0;offset<pending.length;offset+=size*4){
    if(!current())return;
    const batches:OzonListingCandidate[][]=[];
    for(let i=offset;i<Math.min(pending.length,offset+size*4);i+=size)batches.push(pending.slice(i,i+size));
    const completed=await Promise.all(batches.map(async rows=>{
      const submitted=new Set(rows.map(row=>row.sku));
      const accepted=new Set((await send(rows).catch(()=>[])).filter(sku=>submitted.has(sku)));
      buffer.acknowledge([...accepted]);
      return accepted.size===rows.length;
    }));
    if(completed.some(ok=>!ok))return;
  }
}
