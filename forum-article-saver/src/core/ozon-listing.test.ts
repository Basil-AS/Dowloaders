import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { formatOzonProducts, mergeOzonProduct, parseOzonBreadcrumbs, type OzonProduct } from './ozon';
import { ozonListingType, safeOzonListingUrl, scanOzonListing } from './ozon-listing';

const url = new URL('https://www.ozon.ru/product/iron-2607837688/');
const html = `<main><div data-widget="breadCrumbs"><ol>
<li><a href="/category/bytovaya-tehnika-10500/"><span>Бытовая техника</span></a><meta content="1"></li>
<li><a href="/category/tehnika-dlya-doma-10647/"><span>Техника для дома</span></a><meta content="2"></li>
<li><a href="/category/utyugi-i-otparivateli-10679/"><span>Утюги и отпариватели</span></a><meta content="3"></li>
<li><a href="/category/utyugi-10680/"><span>Утюги</span></a><meta content="4"></li>
<li><a href="/category/utyugi-10680/redmond-26303355/"><span>REDMOND</span></a><meta content="5"></li>
</ol></div><div data-widget="recommendations"><a href="/category/fake-42/">Spam</a></div></main>`;
const doc = (markup: string) => {
  const d = new Window().document as unknown as Document;
  d.body.innerHTML = markup;
  return d;
};
const product = (breadcrumbs: ReturnType<typeof parseOzonBreadcrumbs>): OzonProduct => ({
  sku: '2607837688', title: 'Iron', url: url.href, capturedAt: '2026-12-03T10:00:00Z',
  currency: 'RUB', cardPrice: 100, cardPriceLabel: 'С банками', price: 110,
  originalPrice: 150, available: true, rating: 4.8, reviewCount: 123,
  brand: 'REDMOND', description: 'Iron', composition: null, characteristics: [],
  seller: null, breadcrumbs, categoryPath: breadcrumbs.map(x=>x.name),
});

describe('Ozon structured breadcrumbs', () => {
  it('preserves the exact 5-level user sample including brand-filter suffix and category URLs', () => {
    const crumbs = parseOzonBreadcrumbs(doc(html),url);
    expect(crumbs.map(x => x.name)).toEqual(['Бытовая техника','Техника для дома','Утюги и отпариватели','Утюги','REDMOND']);
    expect(crumbs.map(x => x.position)).toEqual([1,2,3,4,5]);
    expect(crumbs.map(x => x.kind)).toEqual(['category','category','category','category','filter']);
    expect(crumbs[4]!.url).toBe('https://www.ozon.ru/category/utyugi-10680/redmond-26303355/');
    const p = product(crumbs);
    const exported = JSON.parse(formatOzonProducts([p],'json'));
    expect(exported.products[0].categoryPath).toHaveLength(5);
    expect(formatOzonProducts([p],'md')).toContain('Бытовая техника → Техника для дома → Утюги и отпариватели → Утюги → REDMOND');
  });
  it('ignores breadcrumbs outside dedicated widget, foreign hosts and invalid links', () => {
    expect(parseOzonBreadcrumbs(doc('<a href="/category/foo/">Not breadcrumb</a>'),url)).toEqual([]);
    const bad = doc('<div data-widget="breadCrumbs"><ol><li><a href="https://evil.test/category/foo/">Evil</a></li><li><a href="/search/?text=iron">Search</a></li></ol></div>');
    expect(parseOzonBreadcrumbs(bad,url)).toEqual([]);
  });
  it('retains existing category hierarchy if lazy enrichment lacks breadcrumbs', () => {
    const before = product(parseOzonBreadcrumbs(doc(html),url));
    const after = mergeOzonProduct(before, { ...before, capturedAt: '2026-12-03T10:01:00Z', breadcrumbs: undefined, categoryPath: undefined });
    expect(after.breadcrumbs).toEqual(before.breadcrumbs);
    expect(after.categoryPath).toEqual(before.categoryPath);
  });
});

describe('Ozon targeted listing detection', () => {
  for (const [pathname,kind] of [
    ['/search/?text=iron','search'], ['/category/utyugi-10680/','category'],
    ['/category/utyugi-10680/redmond-26303355/','category'], ['/seller/brand-store/','seller'],
  ] as const) {
    it('recognizes ' + kind + ' at ' + pathname, () => {
      expect(ozonListingType('https://www.ozon.ru' + pathname)).toBe(kind);
    });
  }
  it('never classifies homepage, suggested links, reviews or lookalike domains as listings', () => {
    for (const value of ['https://www.ozon.ru/','https://www.ozon.ru/product/iron-2607837688/','https://www.ozon.ru/search/suggest/','https://www.ozon.ru/category/','https://ozon.ru.evil.test/search/']) expect(ozonListingType(value)).toBeNull();
  });
  it('reads ONLY the main result widget, excluding sidebar, recommendations, sponsored carousels and duplicated links', () => {
    const d = doc(`<nav><a href="/product/nav-1000/">suggestion</a></nav>
      <div data-widget="recommendations"><a href="/product/other-2000/">you may like</a></div>
      <div data-widget="searchResultsV2">
        <article class="tile-root"><a href="/product/iron-2607837688/?tracking=abc">Iron</a><a href="/product/iron-2607837688/">duplicate</a></article>
        <div data-widget="recommendations"><a href="/product/carousel-3333/">ad</a></div>
        <article class="tile-root"><a href="/product/steam-4000/">Steam</a></article>
      </div>`);
    const result = scanOzonListing(d,new URL('https://www.ozon.ru/search/?text=iron'));
    expect(result.foundResults).toBe(true);
    expect(result.candidates.map(c=>c.sku)).toEqual(['2607837688','4000']);
    expect(result.candidates.map(c=>c.position)).toEqual([1,2]);
    expect(result.candidates[0]!.url).toBe('https://www.ozon.ru/product/iron-2607837688/');
    expect(scanOzonListing(d,new URL('https://www.ozon.ru/')).candidates).toEqual([]);
    expect(scanOzonListing(doc('<a href="/product/x-5555/">suggestion</a>'),new URL('https://www.ozon.ru/search/')).foundResults).toBe(false);
  });
  it('finds category products inside the tileGridDesktop widget seen in the December 2026 HAR', () => {
    const listing = doc(`<nav><a href="/product/other-1111/">navigation</a></nav>
      <div data-widget="tileGridDesktop">
        <a href="/product/tsifrovoe-pianino-roland-fp-30x-bk-1761844433/?at=tracking">Roland</a>
        <a href="/product/tsifrovoe-pianino-roland-fp-30x-bk-1761844433/">duplicate</a>
        <section data-widget="recommendations"><a href="/product/unrelated-2222/">recommendation</a></section>
        <a href="/product/digital-piano-3333/">Another piano</a>
      </div>`);
    const result = scanOzonListing(listing, new URL('https://www.ozon.ru/category/tsifrovoe-fortepiano-13923/?currency_price=70000.000%3B120000.000&keyssize=59466&keysweight=59463'));
    expect(result.foundResults).toBe(true);
    expect(result.candidates.map(c => c.sku)).toEqual(['1761844433', '3333']);
    expect(result.candidates[0]!.url).toBe('https://www.ozon.ru/product/tsifrovoe-pianino-roland-fp-30x-bk-1761844433/');
  });
  it('retains numeric Ozon category facets but excludes sensitive or tracking parameters', () => {
    const source = 'https://www.ozon.ru/category/tsifrovoe-fortepiano-13923/?currency_price=70000.000%3B120000.000&keyssize=59466&keysweight=59463&token=secret&address=private';
    expect(safeOzonListingUrl(source)).toBe('https://www.ozon.ru/category/tsifrovoe-fortepiano-13923/?currency_price=70000.000%3B120000.000&keyssize=59466&keysweight=59463');
  });
  it('discovers later virtual-scroll rows beyond the first 24, within a hard scan cap', () => {
    const links = Array.from({ length: 40 }, (_, i) =>
      '<a href="/product/iron-' + (10000+i) + '/">Item ' + i + '</a>').join('');
    const listing = doc('<div data-widget="searchResultsV2">' + links + '</div>');
    const scanned = scanOzonListing(listing,new URL('https://www.ozon.ru/search/?text=iron'));
    expect(scanned.candidates).toHaveLength(40);
    expect(scanned.candidates[39]!.sku).toBe('10039');
    expect(scanOzonListing(listing,new URL('https://www.ozon.ru/search/'),0).candidates).toEqual([]);
  });
  it('discovers appended results beyond 160 accepted SKUs without moving their positions', () => {
    const ids = Array.from({length: 205}, (_, i) => String(20000+i));
    const links = ids.map(id => '<a href="/product/item-'+id+'/">Item</a>').join('');
    const listing = doc('<div data-widget="tileGridDesktop">'+links+'</div>');
    const url = new URL('https://www.ozon.ru/category/sample-123/');
    const first = scanOzonListing(listing,url);
    expect(first.candidates).toHaveLength(160);
    const acknowledged = new Set(first.candidates.map(c => c.sku));
    const next = scanOzonListing(listing,url,24,acknowledged);
    expect(next.candidates).toHaveLength(24);
    expect(next.candidates[0]).toMatchObject({sku:ids[160],position:161});
    expect(scanOzonListing(listing,url,24,new Set(ids)).candidates).toHaveLength(0);
  });
  it('drops identifying query parameters from captured listing provenance', () => {
    expect(safeOzonListingUrl('https://www.ozon.ru/search/?text=iron&token=secret&location=home&page=2'))
      .toBe('https://www.ozon.ru/search/?text=iron&page=2');
  });
});
