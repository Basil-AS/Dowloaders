import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { formatOzonProducts, mergeOzonProduct, parseOzonBreadcrumbs, type OzonProduct } from './ozon';
import { ozonListingType, safeOzonListingUrl, scanOzonListing, OzonListingBuffer, admitOzonListingBuffer } from './ozon-listing';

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
    ['/category/utyugi-10680/redmond-26303355/','category'], ['/brand/example-brand/skincare-6561/','category'],
    ['/highlight/dopolnitelnaya-skidka-25-5257915/?areause_healthandbeauty=37463&short=N0zAhGp','category'],
    ['/collection/summer-sale-123/','category'], ['/promo/beauty-week/','category'],
    ['/seller/brand-store/','seller'], ['/seller/example-seller/skincare-6561/','seller'], ['/seller/example-seller/products/','seller'],
  ] as const) {
    it('recognizes ' + kind + ' at ' + pathname, () => {
      expect(ozonListingType('https://www.ozon.ru' + pathname)).toBe(kind);
    });
  }
  it('universally scans product tiles on any eligible Ozon catalog page even with unknown path or renamed widget', () => {
    const customPage = doc(`<main><section class="custom-grid">
      <div class="tile-root"><a href="/product/item-one-305561742/">Item 1</a></div>
      <div class="tile-root"><a href="/product/item-two-1211007234/">Item 2</a></div>
    </section></main>`);
    const scan = scanOzonListing(customPage, new URL('https://www.ozon.ru/custom-event-2026/beauty/'));
    expect(scan.foundResults).toBe(true);
    expect(scan.type).toBe('category');
    expect(scan.candidates.map(c => c.sku)).toEqual(['305561742', '1211007234']);
    expect(safeOzonListingUrl('https://www.ozon.ru/highlight/dopolnitelnaya-skidka-25-5257915/?areause_healthandbeauty=37463&short=N0zAhGp'))
      .toBe('https://www.ozon.ru/highlight/dopolnitelnaya-skidka-25-5257915/?areause_healthandbeauty=37463');
  });
  it('never classifies homepage, suggested links, reviews or lookalike domains as listings', () => {
    for (const value of ['https://www.ozon.ru/','https://www.ozon.ru/product/iron-2607837688/','https://www.ozon.ru/search/suggest/','https://www.ozon.ru/category/','https://www.ozon.ru/seller/example-seller/info/','https://www.ozon.ru/seller/example-seller/reviews/','https://ozon.ru.evil.test/search/']) expect(ozonListingType(value)).toBeNull();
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

describe('Ozon primary listing boundaries and virtual rows',()=>{
  it('rejects reused generic grids with real title-wrapper shapes, browsing history and nested recommendations',()=>{
    const tile=(sku:string,title:string)=>'<div class="tile-root" data-index="0"><a href="/product/item-'+sku+'/"></a><a href="/product/item-'+sku+'/">'+title+'</a></div>';
    const d=doc('<div data-widget="searchResultsV2">'+
      '<div data-widget="tileGridDesktop"><div>'+tile('11001','Genuine result with unrelated wording')+tile('11002','Promoted genuine result')+'</div></div>'+
      '<div data-widget="tileGridDesktop"><div class="title-wrapper"><span>Рекомендуем также</span></div><div>'+tile('11003','Unrelated recommendation')+'</div></div>'+
      '<div data-widget="tileGridDesktop"><div>Вы смотрели</div><div>'+tile('11004','Unrelated viewed product')+'</div></div>'+
      '<div data-widget="tileGridDesktop"><div>Подобрали для вас</div><div>'+tile('11005','Suggestion')+'</div></div>'+
      '<div data-widget="recentlyViewed"><div data-widget="tileGridDesktop">'+tile('11006','Viewed')+'</div></div>'+
      '<div data-widget="tileScrollDesktop">'+tile('11007','Slider')+'</div>'+
      '<div><div data-widget="textBlock">Недавно просмотренные товары</div><div data-widget="separator"></div><div data-widget="tileGridDesktop">'+tile('11008','History')+'</div></div>'+
      '</div><div data-widget="tileGridDesktop"><div>Рекомендуем также</div>'+tile('11009','Other grid')+'</div>');
    const scan=scanOzonListing(d,new URL('https://www.ozon.ru/search/?text=Example+Cream'));
    expect(scan.candidates.map(c=>c.sku)).toEqual(['11001','11002']);
    expect(scan.candidates.map(c=>c.position)).toEqual([1,2]);
  });
  it('does not treat a page with only viewed-product grids as actual results',()=>{
    const scan=scanOzonListing(doc('<div data-widget="tileGridDesktop"><div>Вы смотрели</div><div><a href="/product/other-12001/">Other</a></div></div>'),new URL('https://www.ozon.ru/search/?text=No+results'));
    expect(scan).toEqual({type:'search',foundResults:false,candidates:[]});
  });
  it('keeps only the principal SKU of each actual product tile and rejects cross-origin links',()=>{
    const d=doc('<div data-widget="searchResultsV2"><div class="tile-root"><a href="/product/item-12001/">Main</a><a href="/product/item-12002/">Variant</a></div><div class="tile-root"><a href="https://ozon.ru/product/item-12003/">Wrong origin</a><a href="/product/item-12004/">Main</a></div></div>');
    expect(scanOzonListing(d,new URL('https://www.ozon.ru/search/?text=anything')).candidates.map(c=>c.sku)).toEqual(['12001','12004']);
  });
  it('buffers 1000 unique visible rows even when the virtual grid removes them before admission',()=>{
    const buffer=new OzonListingBuffer();
    const u=new URL('https://www.ozon.ru/search/?text=sample');
    for(let page=0;page<10;page++){
      const rows=Array.from({length:100},(_,i)=>'<div class="tile-root"><a href="/product/item-'+(30000+100*page+i)+'/">Item</a></div>').join('');
      const d=doc('<div data-widget="tileGridDesktop">'+rows+'</div>');
      buffer.observe(scanOzonListing(d,u,10000,buffer.known()).candidates);
      const accepted=buffer.batch(12).slice(0,6);buffer.acknowledge(accepted.map(c=>c.sku));
    }
    expect(buffer.size).toBe(1000);
    expect(buffer.waiting).toBe(940);
    const rest=[];
    while(buffer.waiting){const batch=buffer.batch(24);rest.push(...batch);buffer.acknowledge(batch.map(c=>c.sku));}
    expect(rest).toHaveLength(940);
    expect(new Set(rest.map(c=>c.sku)).size).toBe(940);
    expect(rest.at(-1)?.position).toBe(1000);
    expect(buffer.size).toBe(1000);
  });
});

it('retains the observation pass across batches and distinguishes new passes',()=>{
  const first=new OzonListingBuffer(),second=new OzonListingBuffer();
  const c={sku:'101',url:'https://www.ozon.ru/product/item-101/',position:1};
  first.observe([c]);second.observe([c]);
  expect(first.batch(1)[0]?.passId).toBeTruthy();
  expect(first.batch(1)[0]?.passId).not.toBe(second.batch(1)[0]?.passId);
  first.acknowledge(['101']);first.observe([{...c,sku:'102',url:'https://www.ozon.ru/product/item-102/'}]);
  expect(first.batch(1)[0]?.position).toBe(2);
});

describe('Ozon durable admission backpressure',()=>{
  const row=(n:number)=>({sku:String(n),url:'https://www.ozon.ru/product/item-'+n+'/',position:n});
  it('retains virtualized rows discovered while previous writes are pending',async()=>{
    const b=new OzonListingBuffer();
    b.observe([row(101),row(102)]);
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const sending=admitOzonListingBuffer(b,1,async rows=>{await gate;return rows.map(r=>r.sku);},()=>true);
    b.observe([row(103),row(104),row(101)]);
    expect(b.size).toBe(4);
    release();await sending;
    expect(b.batch(10).map(r=>[r.sku,r.position])).toEqual([['103',3],['104',4]]);
    await admitOzonListingBuffer(b,1,async rows=>rows.map(r=>r.sku),()=>true);
    expect(b.waiting).toBe(0);
    expect(b.known().size).toBe(4);
  });
  it('bounds outstanding writes and stops on incomplete acknowledgement',async()=>{
    const b=new OzonListingBuffer();b.observe(Array.from({length:100},(_,i)=>row(1000+i)));
    let active=0,peak=0,calls=0;
    await admitOzonListingBuffer(b,2,async rows=>{
      calls++;peak=Math.max(peak,++active);
      await Promise.resolve();active--;
      return rows[0]!.sku==='1000'?[rows[0]!.sku,'99999']:rows.map(r=>r.sku);
    },()=>true);
    expect(peak).toBe(4);expect(calls).toBe(4);
    expect(b.waiting).toBe(93);
    expect(b.batch(1)[0]?.sku).toBe('1001');
    await admitOzonListingBuffer(b,10,async rows=>rows.map(r=>r.sku),()=>true);
    expect(b.waiting).toBe(0);
  });
  it('does not send later batches after the source changes',async()=>{
    const b=new OzonListingBuffer();b.observe(Array.from({length:20},(_,i)=>row(2000+i)));
    let current=true,calls=0;
    await admitOzonListingBuffer(b,2,async rows=>{calls++;current=false;return rows.map(r=>r.sku);},()=>current);
    expect(calls).toBe(4);expect(b.waiting).toBe(12);
  });
});
