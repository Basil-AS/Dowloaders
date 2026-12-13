import {describe,it,expect} from 'vitest';
import {readUaePage,scanUaeListing,uaeListingMarket,uaeProductKey,UAE_MARKETS,type UaeMarketId} from './uae-marketplaces';

const cases:[UaeMarketId,string,string,string][]=[
  ['jumbo','https://www.jumbo.ae/personal-computers.html','product-item','/p/laptop-1'],
  ['carrefour','https://www.carrefouruae.com/mafuae/en/c/NF4070501','product-card','/p/laptop-1'],
  ['virgin','https://www.virginmegastore.ae/en/electronics-accessories/computers/c/n01010102','product-item','/p/laptop-1'],
  ['sharafdg','https://uae.sharafdg.com/c/computing/laptops/','product-card','/product/laptop-1'],
  ['emax','https://uae.emaxme.com/shop-laptoptabletandcomputeraccessories-laptops','product-card','/product/laptop-1'],
  ['noon','https://www.noon.com/uae-en/electronics-and-mobiles/computers-and-accessories/computers-new/laptops/','ProductBox-card','/p/laptop-1'],
];
describe('UAE marketplace browser adapters',()=>{
  it.each(cases)('detects %s listing routes and rejects their product URLs as listing pages',(market,url,_card,path)=>{
    expect(uaeListingMarket(url)).toBe(market);
    const product=new URL(path,new URL(url).origin).href;expect(uaeProductKey(product,market)).toBe(product);expect(uaeListingMarket(product)).toBeNull();
  });
  it.each(cases)('detects %s and extracts only its main rendered product card', (market,url,card,path)=>{
    const price=market==='sharafdg'?'D 2 499,00':'2,499 AED';
    const doc=new DOMParser().parseFromString(`<title>Computers</title><body><main><div class="${card}" data-product-id="SKU-1"><a href="${path}"><h2>Notebook Pro</h2></a><span class="price">${price}</span><img src="https://cdn.example.test/laptop.jpg?token=private"></div><section class="recommendations"><div class="${card}" data-product-id="BAD"><a href="${path}"><h2>Recommended product</h2></a></div></section></main><aside><div class="${card}" data-product-id="BAD2"><a href="${path}"><h2>Recommended product</h2></a></div></aside></body>`,'text/html');
    const result=readUaePage(doc,url)!;
    expect(result.market).toBe(market);expect(result.shop).toBe(UAE_MARKETS[market].label);expect(result.pageType).toBe('listing');expect(result.products).toHaveLength(1);
    expect(result.products[0]).toMatchObject({sku:'SKU-1',name:'Notebook Pro',price:2499,currency:'AED',source:'listing',image:'https://cdn.example.test/laptop.jpg'});
  });
  it('reads product JSON-LD including description, specifications and a safe canonical URL',()=>{
    const doc=new DOMParser().parseFromString(`<title>Notebook</title><script type="application/ld+json">{"@type":"Product","sku":"N-42","name":"Laptop X","url":"https://uae.sharafdg.com/product/laptop-x/","description":"A laptop","brand":{"name":"Acme"},"image":"https://img.example.test/x.jpg","offers":{"price":"3299.00","priceCurrency":"AED","availability":"https://schema.org/InStock"},"additionalProperty":[{"name":"RAM","value":"16 GB"}]}</script>`,'text/html');
    const result=readUaePage(doc,'https://uae.sharafdg.com/product/laptop-x/');
    expect(result?.pageType).toBe('product');expect(result?.products[0]).toMatchObject({sku:'N-42',name:'Laptop X',price:3299,currency:'AED',brand:'Acme',description:'A laptop',availability:'https://schema.org/InStock',specifications:{RAM:'16 GB'}});
  });
  it('reads Emax product metadata without assuming its React page uses a main element',()=>{
    const doc=new DOMParser().parseFromString(`<title>MacBook Pro</title><h1>MacBook Pro</h1><meta property="product:id" content="01M65YHW"><meta property="product:price:amount" content="9399"><meta property="product:availability" content="in stock"><meta property="product:brand" content="APPLE"><meta property="product:description" content="Apple notebook"><meta property="product:image" content="https://cdn.example.test/mac.jpg?q=track">`,'text/html');
    const result=readUaePage(doc,'https://uae.emaxme.com/buy-macbook-pro-p-01M65YHW.html');
    expect(result?.pageType).toBe('product');expect(result?.products[0]).toMatchObject({sku:'01M65YHW',price:9399,currency:'AED',availability:'in stock',brand:'APPLE',description:'Apple notebook',image:'https://cdn.example.test/mac.jpg'});
  });
  it('reads Sharaf DG product metadata and keeps the original offer price separate',()=>{
    const doc=new DOMParser().parseFromString(`<title>Onsor Laptop</title><h1>Onsor Laptop</h1><meta property="product:retailer_part_no" content="S500916592"><meta property="product:price:amount" content="2999.00"><meta property="product:original_price:amount" content="3299.00"><meta property="og:image" content="https://pimcdn.sharafdg.com/images/S500916592_1?cache=1">`,'text/html');
    const result=readUaePage(doc,'https://uae.sharafdg.com/product/onsor-laptop/');expect(result?.products[0]).toMatchObject({sku:'S500916592',price:2999,originalPrice:3299,currency:'AED',image:'https://pimcdn.sharafdg.com/images/S500916592_1'});
  });
  it('deduplicates structured listing products and rejects product URLs from other shops',()=>{
    const doc=new DOMParser().parseFromString(`<main><script type="application/ld+json">{"@type":"ItemList","itemListElement":[{"@type":"ListItem","item":{"@type":"Product","sku":"X","name":"Laptop","url":"/p/laptop"}},{"@type":"ListItem","item":{"@type":"Product","sku":"Y","name":"External","url":"https://example.com/p/y"}}]}</script></main>`,'text/html');
    const result=readUaePage(doc,'https://www.noon.com/uae-en/c/laptops/');expect(result?.products).toHaveLength(1);expect(result?.products[0]?.sku).toBe('X');
  });
  it('only emits product-card candidates from the primary result region for the auto-capture queue',()=>{
    const [market,url,card,path]=cases[3]!;
    const doc=new DOMParser().parseFromString(`<body><main><div class="${card}" data-product-id="S-1"><a href="${path}"><h2>Notebook</h2></a><span class="price">AED 2,499</span></div></main><aside><div class="${card}"><a href="${path}"><h2>Recommended</h2></a></div></aside></body>`,'text/html');
    expect(scanUaeListing(doc,url)).toMatchObject([{name:'Notebook',source:'listing',price:2499}]);
  });
  it('does not claim unrelated pages or arbitrary off-site URLs',()=>{
    const doc=new DOMParser().parseFromString('<main><a href="https://example.com/product/1">not a product</a></main>','text/html');
    expect(readUaePage(doc,'https://example.com')).toBeNull();
    expect(readUaePage(doc,'http://www.noon.com/product/1')).toBeNull();
  });
});
