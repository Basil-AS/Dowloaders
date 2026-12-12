import { isOzonUrl, ozonSku } from './ozon';

/** Only deliberate search/category/seller results qualify; homepage recommendations do not. */
export type OzonListingType = 'search' | 'category' | 'seller';
export interface OzonListingCandidate {
  sku: string;
  url: string;
  position: number;
}
export interface OzonListingScan {
  type: OzonListingType | null;
  foundResults: boolean;
  candidates: OzonListingCandidate[];
}

/** Never store login/session/location query parameters in exported listing provenance. */
export function safeOzonListingUrl(value: string | URL): string | null {
  const type = ozonListingType(value);
  if (!type) return null;
  const u = new URL(String(value));
  const params = new URLSearchParams();
  if (type === 'search') {
    const term = u.searchParams.get('text');
    if (term) params.set('text', term.slice(0, 200));
  }
  // Retain only non-identifying catalog filters so separate filtered result sets
  // are not conflated. Ozon uses currency_price and keys<facet> numeric IDs.
  for (const [key, value] of u.searchParams) {
    if (key === 'currency_price' && /^\d+(?:\.\d+)?;\d+(?:\.\d+)?$/.test(value)) {
      params.set(key, value);
    } else if (/^keys[a-z0-9_]{1,48}$/i.test(key) && /^\d{1,12}(?:[;,]\d{1,12})*$/.test(value)) {
      params.set(key, value);
    }
  }
  const page = u.searchParams.get('page');
  if (page && /^\d{1,4}$/.test(page)) params.set('page', page);
  u.search = params.toString();
  u.hash = '';
  return u.href;
}

export function ozonListingType(value: string | URL | undefined): OzonListingType | null {
  if (!isOzonUrl(value)) return null;
  const pathname = new URL(String(value)).pathname;
  if (/^\/search\/?$/.test(pathname)) return 'search';
  if (/^\/category\/[a-z0-9][a-z0-9-]+(?:\/[a-z0-9][a-z0-9-]+)?\/?$/i.test(pathname)) return 'category';
  if (/^\/seller\/[a-z0-9][a-z0-9-]*\/?$/i.test(pathname)) return 'seller';
  return null;
}

/**
 * Fail closed: query ONLY explicit primary-result widgets, never all links on a
 * search page. Ozon changes widget names occasionally; add a fixture when a new
 * name is observed instead of falling back to global product links.
 */
const RESULT_ROOTS = [
  '[data-widget="searchResultsV2"]',
  // Ozon category pages (December 2026 HAR) render the primary catalog as tileGridDesktop.
  '[data-widget="tileGridDesktop"]',
  '[data-widget="catalogResults"]',
  '[data-widget="catalogResultsV2"]',
  '[data-widget="sellerProducts"]',
  '[data-widget="sellerProductsV2"]',
  '.widget-search-result-container',
].join(', ');
const EXCLUDED = [
  '[data-widget*="recommend" i]',
  '[data-widget*="suggest" i]',
  '[data-widget*="carousel" i]',
  '[data-widget*="banner" i]',
  '[data-widget*="advert" i]',
  '[data-widget*="sponsor" i]',
  '[class*="recommend" i]',
  '[class*="carousel" i]',
  '[data-testid="ad-card"]',
].join(', ');

/** Does not initiate requests. Scan enough loaded results for later virtual-scroll rows;
 * callers enqueue at most a small new batch. Never scan an unbounded page. */
export function scanOzonListing(doc: Document, pageUrl: URL, max = 160, accepted?: ReadonlySet<string>): OzonListingScan {
  const type = ozonListingType(pageUrl);
  const limit = Math.max(0, Math.min(160, Number.isFinite(max) ? Math.floor(max) : 0));
  if (!type) return { type: null, foundResults: false, candidates: [] };
  const roots = [...doc.querySelectorAll(RESULT_ROOTS)];
  if (!roots.length) return { type, foundResults: false, candidates: [] };
  if (!limit) return { type, foundResults: true, candidates: [] };
  const candidates: OzonListingCandidate[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    for (const link of root.querySelectorAll('a[href*="/product/"]')) {
      if (link.closest(EXCLUDED)) continue;
      const href = link.getAttribute('href');
      if (!href) continue;
      let u: URL;
      try { u = new URL(href, pageUrl); } catch { continue; }
      const sku = ozonSku(u);
      if (!sku || seen.has(sku)) continue;
      if (seen.size >= 10000) return { type, foundResults: true, candidates };
      seen.add(sku);
      // The batch limit applies to new rows, not the already processed prefix.
      if (accepted?.has(sku)) continue;
      u.search = ''; u.hash = '';
      candidates.push({ sku, url: u.href, position: seen.size });
      if (candidates.length >= limit) return { type, foundResults: true, candidates };
    }
  }
  return { type, foundResults: true, candidates };
}
