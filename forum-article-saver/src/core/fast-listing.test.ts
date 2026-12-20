import {quickCommerceSnapshot} from './quick-commerce';
import {describe,it,expect} from 'vitest';
import {fastListingMarket,fastScope,scanFastListing,mergeFastRows,formatFastSession,formatFastSessionFile,type FastSession} from './fast-listing';
import {marketplaces} from './marketplaces';
const pass='00000000-0000-4000-8000-000000000001',now=new Date('2025-01-01T00:00:00Z');
const doc=(html:string)=>new DOMParser().parseFromString('<main>'+html+'</main>','text/html');
const url='https://www.ozon.ru/search/?text=sample&page=1';
const tile=(id:string)=>'<div class="tile-root"><a href="/product/example-'+id+'/"><span class="tsBody500Medium">Example '+id+'</span></a><span class="tsHeadline500Medium">от 900 ₽</span><span class="tsBodyControl300XSmall">4,4</span><span class="tsBodyControl300XSmall">123 отзыва</span></div>';
const base=(over:Partial<FastSession>={}):FastSession=>({id:'s',market:'ozon',active:true,paused:false,generation:0,startedAt:now.toISOString(),stoppedAt:null,sourceTabId:1,scopeHash:'hash',sourceUrl:'https://www.ozon.ru/search/',rows:[],lastError:null,...over});
describe('universal listing-only capture',()=>{
  it('uses the registry for all providers and rejects unsupported routes',()=>{
  const samples:Record<keyof typeof marketplaces,string>={lavka:'https://lavka.yandex.ru/search?text=sample',ggsel:'https://ggsel.net/catalog/example',plati:'https://plati.market/games/example/123/',ozon:url,ali:'https://aliexpress.ru/wholesale?SearchText=sample',wb:'https://www.wildberries.ru/catalog/0/search.aspx?search=sample',yandexmarket:'https://market.yandex.ru/search?text=sample',jumbo:'https://www.jumbo.ae/personal-computers.html',carrefour:'https://www.carrefouruae.com/mafuae/en/c/NF4070501',virgin:'https://www.virginmegastore.ae/en/c/laptops',sharafdg:'https://uae.sharafdg.com/c/laptops/',emax:'https://uae.emaxme.com/shop-laptop',noon:'https://www.noon.com/uae-en/search',amazon:'https://www.amazon.ae/s?k=sample',ulybka:'https://www.r-ulybka.ru/catalog/sample/',perekrestok:'https://www.perekrestok.ru/catalog/sample',vkusvill:'https://vkusvill.ru/goods/sample/',dns:'https://www.dns-shop.ru/search/?q=sample',citilink:'https://www.citilink.ru/catalog/elektronnye-knigi/'};
    for(const [market,address] of Object.entries(samples))expect(fastListingMarket(address)).toBe(market);
    expect(fastListingMarket('https://www.ozon.ru/product/example-123456789/')).toBeNull();
    expect(fastListingMarket('https://market.yandex.ru/showcaptcha')).toBeNull();
    expect(fastScope(url)).toBe(fastScope(url.replace('page=1','page=2')));
    expect(fastScope(url)).not.toBe(fastScope(url.replace('sample','other')));
  });
  it('keeps only primary Ozon rows and retains an explicitly minimum listing price',()=>{
    const html='<div data-widget="searchResultsV2">'+tile('123456789')+'<section data-widget="recommendation">'+tile('123456790')+'</section></div>';
    const rows=scanFastListing(doc(html),url,pass,now);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.product).toMatchObject({sku:'123456789',source:'listing',price:null,listingPrice:900,listingPriceBasis:'minimum',rating:4.4,reviewCount:123});
    expect(quickCommerceSnapshot(doc(html),url,'listing',true)).toMatchObject({count:1,text:'Example 123456789 — от 900 ₽'});
    const s=mergeFastRows(base(),rows,base().sourceUrl).session;
    const again=mergeFastRows(s,rows,base().sourceUrl);
    expect(again.session.rows).toHaveLength(1);expect(again.accepted).toEqual(['123456789']);
    expect(mergeFastRows(base({market:'wb'}),rows,base().sourceUrl).accepted).toEqual([]);
    const exported=JSON.parse(formatFastSession(s,'json',true,'Ozon'));
    expect(exported.collection).toMatchObject({mode:'listing_only',detailsRequested:0,completeCatalog:false,collectedCount:1});
    expect(exported.products[0].dataQuality.fieldStates).toMatchObject({price:'unknown',listingPrice:'present',description:'deferred'});
    expect(exported.products[0].captureSource.sourceUrl).not.toContain('sample');
  });
  it('preserves more than one bounded delivery batch and does not change earlier price observations',()=>{
    const html='<div data-widget="searchResultsV2">'+Array.from({length:250},(_,i)=>tile(String(123456789+i))).join('')+'</div>';
    const rows=scanFastListing(doc(html),url,pass,now);expect(rows).toHaveLength(250);
    let s=base();for(let i=0;i<rows.length;i+=80)s=mergeFastRows(s,rows.slice(i,i+80),s.sourceUrl).session;
    expect(s.rows).toHaveLength(250);
    expect(mergeFastRows(s,rows.slice(0,80),s.sourceUrl).session).toBe(s);
  });
  it('uses the actual WB primary grid and does not promote a minimum price to ordinary price',()=>{
    const wbTile=(id:string)=>'<article class="product-card" data-nm-id="'+id+'"><a data-testid="product-card-link" href="/catalog/'+id+'/detail.aspx"></a><span data-testid="productName">Example</span><span data-testid="product-card-current-price">от 123 ₽</span></article>';
    const html='<div class="catalog-page__content"><div class="product-card-list">'+wbTile('123456789')+'<div class="commonCarousel">'+wbTile('123456790')+'</div></div></div>';
    const rows=scanFastListing(doc(html),'https://www.wildberries.ru/catalog/0/search.aspx?search=sample',pass,now);
    expect(rows).toHaveLength(1);expect(rows[0]?.product).toMatchObject({id:'123456789',price:null,listingPrice:123,listingPriceBasis:'minimum'});
    expect(quickCommerceSnapshot(doc(html),'https://www.wildberries.ru/catalog/0/search.aspx?search=sample','listing',true)).toMatchObject({count:1,text:'Example — от 123 ₽'});
  });
});

it('writes the full listing-only JSON with the same coverage and original observations',async()=>{
  const rows=scanFastListing(doc('<div data-widget="searchResultsV2">'+tile('123456789')+tile('123456790')+'</div>'),url,pass,now);
  const s=mergeFastRows(base(),rows,base().sourceUrl).session;
  const file=await formatFastSessionFile(s,'json',true,'Ozon');
  if(typeof file==='string')throw Error('Expected Blob');
  const actual=JSON.parse(await file.text()),expected=JSON.parse(formatFastSession(s,'json',true,'Ozon'));
  expect({...actual,exportedAt:null}).toEqual({...expected,exportedAt:null});
});

it('formats listing-only TXT without Markdown markers and keeps identifying fields',()=>{
  const rows=scanFastListing(doc('<div data-widget="searchResultsV2">'+tile('123456789')+'</div>'),url,pass,now);
  const s=mergeFastRows(base(),rows,base().sourceUrl).session;
  const text=formatFastSession(s,'txt',true,'Ozon');
  expect(text).toContain('Example 123456789');
  expect(text).toContain('123456789');
  expect(text).not.toMatch(/^#{1,6}\s|^\s*[-*]\s|^\s*~{3}/m);
});

