import {describe,it,expect} from 'vitest';
import {readUaePage,scanUaeListing,uaeListingMarket,uaeProductKey,UAE_MARKETS,type UaeMarketId} from './uae-marketplaces';
import {detectMarketplace} from './marketplaces';

const cases:[UaeMarketId,string,string,string][]=[
  ['jumbo','https://www.jumbo.ae/personal-computers.html','product-item','/p/laptop-1'],
  ['carrefour','https://www.carrefouruae.com/mafuae/en/c/NF4070501','product-card','/p/laptop-1'],
  ['virgin','https://www.virginmegastore.ae/en/electronics-accessories/computers/c/n01010102','product-item','/p/laptop-1'],
  ['sharafdg','https://uae.sharafdg.com/c/computing/laptops/','product-card','/product/laptop-1'],
  ['emax','https://uae.emaxme.com/shop-laptoptabletandcomputeraccessories-laptops','product-card','/product/laptop-1'],
  ['noon','https://www.noon.com/uae-en/electronics-and-mobiles/computers-and-accessories/computers-new/laptops/','ProductBox-card','/p/laptop-1'],
  ['amazon','https://www.amazon.ae/s?k=laptops','s-result-item','/dp/B0C1234XYZ'],
  ['ulybka','https://www.r-ulybka.ru/catalog/int/kosmetika/','MuiCard-root','/catalog/int/goods/balzam-lippenpflegestift/DMD1460333/'],
  ['perekrestok','https://www.perekrestok.ru/catalog/novinki','product-card','/product/belok--4235685'],
  ['vkusvill','https://vkusvill.ru/goods/sladosti-i-deserty/','ProductCard','/goods/tort-marakuyya-18825/'],
  ['dns','https://www.dns-shop.ru/search/?q=books','catalog-product','/product/1fcb01c652cdf20e/book-reader/'],
  ['citilink','https://www.citilink.ru/catalog/elektronnye-knigi/','SnippetProductVerticalLayout','/product/e-book-reader-2135351/'],
];
describe('retail marketplace browser adapters',()=>{
  it.each(cases)('detects %s listing routes and rejects their product URLs as listing pages',(market,url,_card,path)=>{
    expect(uaeListingMarket(url)).toBe(market);
    const product=new URL(path,new URL(url).origin).href;expect(uaeProductKey(product,market)).toBe(market==='amazon'?product+'/':product);expect(uaeListingMarket(product)).toBeNull();
  });
  it.each(cases)('detects %s and extracts only its main rendered product card', (market,url,card,path)=>{
    const price=market==='sharafdg'?'D 2 499,00':market==='amazon'?'AED 2,499.00':['ulybka','perekrestok','vkusvill'].includes(market)?'2 499 ₽':'2,499 AED';
    const amazonCard=market==='amazon'?`data-component-type="s-search-result" data-asin="B0C1234XYZ"`:market==='dns'?`data-id="product" data-code="9217495"`:market==='citilink'?`data-meta-name="SnippetProductVerticalLayout" data-meta-product-id="2135351"`:`data-product-id="SKU-1"`;
    const anchor=market==='amazon'?`<h2><a href="${path}"><span>Notebook Pro</span></a></h2>`:`<a href="${path}"><h2>Notebook Pro</h2></a>`;
    const recommendations=market==='amazon'?`<section class="recommendations"><div data-component-type="s-search-result" data-asin="B0D5678ABC"><h2><a href="/dp/B0D5678ABC"><span>Recommended product</span></a></h2></div></section>`:`<section class="recommendations"><div class="${card}" data-product-id="BAD"><a href="${path}"><h2>Recommended product</h2></a></div></section>`;
    const extraId=market==='ulybka'?'id="product_card_SKU-1"':'';
    const listingCard=`<div class="${market==='vkusvill'?'ProductCard js-datalayer-catalog-list-item':card}" ${amazonCard} ${extraId}>${anchor}<span class="${market==='dns'?'catalog-product__price':market==='citilink'?'':'a-price'}" ${market==='citilink'?'data-meta-name="Snippet__price"':''}>${market==='amazon'?`<span class="a-offscreen">${price}</span>`:price}</span><img class="s-image" src="https://cdn.example.test/laptop.jpg?token=private"></div>`;
    const listingRegion=market==='vkusvill'?`<div class="ProductCards__list">${listingCard}</div>`:market==='dns'?`<div class="catalog-products" data-catalog-products>${listingCard}</div>`:market==='citilink'?`<div data-meta-name="ProductListLayout">${listingCard}</div>`:listingCard;
    const doc=new DOMParser().parseFromString(`<title>Computers</title><body><main>${listingRegion}${recommendations}</main><aside><div class="${card}" data-product-id="BAD2" ${market==='ulybka'?'id="product_card_BAD2"':''}><a href="${path}"><h2>Recommended product</h2></a></div></aside></body>`,'text/html');
    const result=readUaePage(doc,url)!;
    expect(result.market).toBe(market);expect(result.shop).toBe(UAE_MARKETS[market].label);expect(result.pageType).toBe('listing');expect(result.products).toHaveLength(1);
    expect(result.products[0]).toMatchObject({sku:market==='amazon'?'B0C1234XYZ':market==='dns'?'9217495':market==='citilink'?'2135351':'SKU-1',name:'Notebook Pro',price:2499,currency:['ulybka','perekrestok','vkusvill','dns','citilink'].includes(market)?'RUB':'AED',source:'listing',image:'https://cdn.example.test/laptop.jpg'});
  });
  it('reads product JSON-LD including description, specifications and a safe canonical URL',()=>{
    const doc=new DOMParser().parseFromString(`<title>Notebook</title><script type="application/ld+json">{"@type":"Product","sku":"N-42","name":"Laptop X","url":"https://uae.sharafdg.com/product/laptop-x/","description":"A laptop","brand":{"name":"Acme"},"image":"https://img.example.test/x.jpg","offers":{"price":"3299.00","priceCurrency":"AED","availability":"https://schema.org/InStock"},"additionalProperty":[{"name":"RAM","value":"16 GB"}]}</script>`,'text/html');
    const result=readUaePage(doc,'https://uae.sharafdg.com/product/laptop-x/');
    expect(result?.pageType).toBe('product');expect(result?.products[0]).toMatchObject({sku:'N-42',name:'Laptop X',price:3299,currency:'AED',brand:'Acme',description:'A laptop',availability:'https://schema.org/InStock',specifications:{RAM:'16 GB'}});
  });
  it('parses DNS product cards from the scoped catalog, preserving the visible item code and RUB price',()=>{
    const url='https://www.dns-shop.ru/search/?q=books';
    const doc=new DOMParser().parseFromString(`<div class="catalog-products" data-catalog-products><div class="catalog-product" data-id="product" data-code="9217495"><a class="catalog-product__name" href="/product/1fcb01c652cdf20e/ebook-reader/">6\" Электронная книга Example</a><span class="catalog-product__price">22 999 ₽</span><img alt="Reader" src="https://cdn.example.test/reader.jpg"></div><aside><div class="catalog-product" data-id="product" data-code="BAD"><a href="/product/1fcb01c652cdf20e/ebook-reader/">Suggested</a></div></aside></div>`,'text/html');
    const result=readUaePage(doc,url)!;expect(result.market).toBe('dns');expect(result.pageType).toBe('listing');expect(scanUaeListing(doc,url)).toMatchObject([{sku:'9217495',name:'6\" Электронная книга Example',price:22999,currency:'RUB',source:'listing'}]);
  });
  it('parses Citylink listing cards and normalized structured product detail identity and observed offer fields',()=>{
    const url='https://www.citilink.ru/catalog/elektronnye-knigi/';
    const listing=new DOMParser().parseFromString(`<main><div data-meta-name="ProductListLayout"><div data-meta-name="SnippetProductVerticalLayout" data-meta-product-id="2135351"><a title="Электронная книга Example" href="/product/ebook-reader-2135351/"></a><span data-meta-name="Snippet__price">9990₽</span></div></div><section class="recommendations"><div data-meta-name="ProductListLayout"><div data-meta-name="SnippetProductVerticalLayout"><a title="Suggested" href="/product/suggested-1234567/"></a></div></div></section></main>`,'text/html');
    expect(scanUaeListing(listing,url)).toMatchObject([{sku:'2135351',name:'Электронная книга Example',price:9990,currency:'RUB',source:'listing'}]);
    expect(uaeProductKey('https://www.citilink.ru/product/elektronnaya-kniga-digma-m2-6-temno-seryi-b-u-M00303242/','citilink')).toBe('https://www.citilink.ru/product/elektronnaya-kniga-digma-m2-6-temno-seryi-b-u-M00303242/');
    const detailUrl='https://www.citilink.ru/product/ebook-reader-2135351/';
    const detail=new DOMParser().parseFromString(`<title>Электронная книга Example</title><link rel="canonical" href="${detailUrl}"><h1>Электронная книга Example</h1><script type="application/ld+json">{"@type":"Product","sku":"2135351","name":"Электронная книга Example","url":"www.citilink.ru/product/ebook-reader-2135351/","offers":{"price":"9990","priceCurrency":"RUB","availability":"InStock","seller":{"@type":"Organization","name":"Ситилинк"},"priceSpecification":{"@type":"UnitPriceSpecification","priceType":"https://schema.org/StrikethroughPrice","price":"11990","priceCurrency":"RUB"}},"aggregateRating":{"ratingValue":4.5,"ratingCount":2}}</script>`,'text/html');
    expect(readUaePage(detail,detailUrl)?.products[0]).toMatchObject({sku:'2135351',name:'Электронная книга Example',price:9990,currency:'RUB',originalPrice:11990,sellerName:'Ситилинк',rating:4.5,ratingCount:2});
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
  it('reads Amazon.ae detail fields, normalizes ASIN URLs and parses specifications',()=>{
    const doc=new DOMParser().parseFromString(`<title>Notebook Pro: 16GB RAM, 1TB SSD</title><h1 id="productTitle">Notebook Pro</h1><input id="ASIN" value="B0C1234XYZ"><div id="corePriceDisplay_desktop_feature_div"><span class="a-offscreen">AED 4,299.00</span></div><div class="basisPrice"><span class="a-offscreen">AED 4,999.00</span></div><a id="bylineInfo">Visit the Acme Store</a><div id="availability"><span>In Stock</span></div><div id="feature-bullets">Fast laptop with 16 GB RAM</div><img id="landingImage" data-old-hires="https://images.example.test/laptop.jpg"><table id="productDetails_techSpec_section_1"><tr><th>RAM</th><td>16 GB</td></tr></table>`,'text/html');
    const result=readUaePage(doc,'https://www.amazon.ae/gp/product/B0C1234XYZ?th=1');
    expect(result?.pageType).toBe('product');expect(result?.products[0]).toMatchObject({sku:'B0C1234XYZ',url:'https://www.amazon.ae/dp/B0C1234XYZ/',price:4299,currency:'AED',originalPrice:4999,brand:'Acme',description:'Fast laptop with 16 GB RAM',availability:'In Stock',image:'https://images.example.test/laptop.jpg',specifications:{RAM:'16 GB'}});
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
  it('parses Ulybka Radugi catalog cards and keeps the original CDN image URL',()=>{
    const url='https://www.r-ulybka.ru/catalog/int/kosmetika/';
    const doc=new DOMParser().parseFromString(`<main><div class="MuiCard-root" id="product_card_DMD1460333"><a href="/catalog/int/goods/balzam-lippenpflegestift/DMD1460333/?f=filter"></a><img alt="Бальзам для губ SPF 30" src="/_next/image/?url=https%3A%2F%2Fstorage.example.test%2FDMD1460333.jpg&w=384&q=75"><span>160 ₽</span></div><section class="recommendations"><div class="MuiCard-root" id="product_card_BAD"><a href="/catalog/int/goods/recommended/BAD/"><img alt="Recommended"></a></div></section></main>`,'text/html');
    expect(uaeListingMarket(url)).toBe('ulybka');expect(scanUaeListing(doc,url)).toMatchObject([{sku:'DMD1460333',name:'Бальзам для губ SPF 30',price:160,currency:'RUB',image:'https://storage.example.test/DMD1460333.jpg'}]);
  });
  it('parses Perekrestok search and result cards without collecting recommendation carousels',()=>{
    const url='https://www.perekrestok.ru/?search=молоко';
    const doc=new DOMParser().parseFromString(`<main><div class="product-card"><a class="product-card__link" href="/product/moloko--4235685"></a><img alt="Молоко 2.5%, 900 мл" src="https://images.example.test/milk.jpg"><span class="product-card__balance-badge">В наличии много</span><span class="product-card__price-value">129,99 ₽</span></div><section class="ProductCardRecommendations-module__carousel"><div class="product-card"><a href="/product/other--123"></a><img alt="Recommended"></div></section></main>`,'text/html');
    expect(uaeListingMarket(url)).toBe('perekrestok');expect(scanUaeListing(doc,url)).toMatchObject([{sku:'4235685',name:'Молоко 2.5%, 900 мл',price:129.99,currency:'RUB',availability:'В наличии много'}]);
  });
  it('parses VkusVill cards with numeric product ids and ruble prices',()=>{
    const url='https://vkusvill.ru/goods/sladosti-i-deserty/';
    const doc=new DOMParser().parseFromString(`<main><div class="ProductCards__list"><div class="ProductCard js-datalayer-catalog-list-item" data-id="18825"><a class="js-datalayer-catalog-list-name" href="/goods/tort-marakuyya-18825/">Торт "Маракуйя", 500 г</a><span class="ProductCard__price">640 руб</span><img alt="Торт Маракуйя" src="https://img.vkusvill.ru/tort.webp?cache=1"></div></div></main>`,'text/html');
    expect(scanUaeListing(doc,url)).toMatchObject([{sku:'18825',name:'Торт "Маракуйя", 500 г',price:640,currency:'RUB',image:'https://img.vkusvill.ru/tort.webp'}]);
    const detail=new DOMParser().parseFromString(`<script type="application/ld+json">{"@type":"Product","sku":18825,"name":"Торт Маракуйя","url":"https://vkusvill.ru/goods/tort-marakuyya-18825/","description":"Торт с фруктовым желе","brand":{"name":"ВкусВилл"},"offers":{"price":640,"priceCurrency":"RUB","availability":"https://schema.org/InStock"},"additionalProperty":[{"name":"Вес","value":"500 г"}]}</script>`,'text/html');
    expect(readUaePage(detail,'https://vkusvill.ru/goods/tort-marakuyya-18825/')?.products[0]).toMatchObject({sku:'18825',price:640,currency:'RUB',specifications:{Вес:'500 г'}});
  });
  it('recognizes product search URLs for all three Russian stores',()=>{
    expect(uaeListingMarket('https://www.perekrestok.ru/?search=молоко')).toBe('perekrestok');
    expect(uaeListingMarket('https://vkusvill.ru/search/?q=молоко')).toBe('vkusvill');
    expect(uaeListingMarket('https://www.r-ulybka.ru/catalog/int/kosmetika/?query=крем')).toBe('ulybka');
  });
  it.each([
    ['https://www.r-ulybka.ru/catalog/int/kosmetika/','ulybka'],
    ['https://www.perekrestok.ru/product/moloko--4235685','perekrestok'],
    ['https://vkusvill.ru/goods/tort-marakuyya-18825/','vkusvill'],
  ])('detects the %s marketplace for the popup panel', (url,market)=>expect(detectMarketplace(url)).toBe(market));
});

describe('retail page identity',()=>{
  it('selects JSON-LD matching the requested product instead of the first recommendation',()=>{
    const url='https://uae.sharafdg.com/product/actual/';
    const doc=new DOMParser().parseFromString('<script type="application/ld+json">[{"@type":"Product","name":"Other","url":"/product/other/","sku":"OTHER"},{"@type":"Product","name":"Actual","url":"/product/actual/","sku":"ACTUAL"}]</script>','text/html');
    expect(readUaePage(doc,url)?.products).toMatchObject([{name:'Actual',sku:'ACTUAL',source:'product'}]);
  });
  it('does not export recommendation cards as a listing on an unrecognized detail page',()=>{
    const doc=new DOMParser().parseFromString('<main><div class="product-card"><a href="/product/other/"><h2>Other</h2></a></div></main>','text/html');
    const capture=readUaePage(doc,'https://uae.sharafdg.com/product/actual/');
    expect(capture?.pageType).toBe('other');expect(capture?.products).toEqual([]);
  });
  it('rejects credential-bearing and nonstandard-port store URLs',()=>{
    expect(uaeProductKey('https://name@www.noon.com/uae-en/p/item/')).toBeNull();
    expect(uaeListingMarket('https://www.noon.com:8443/uae-en/search')).toBeNull();
  });
});

describe('shared retail field semantics',()=>{
  it('keeps offer range separate from original price and rating count separate from reviews',()=>{
    const url='https://uae.sharafdg.com/product/example/';
    const doc=new DOMParser().parseFromString('<h1>Example</h1><script type="application/ld+json">'+JSON.stringify({'@type':'Product',url,sku:'EXAMPLE',name:'Example',image:['https://cdn.example.test/a.jpg','https://cdn.example.test/b.jpg'],offers:{'@type':'AggregateOffer',lowPrice:10,highPrice:25,priceCurrency:'AED'},aggregateRating:{ratingValue:4.7,ratingCount:100}})+'</script><table class="specification"><tr><th>Состав</th><td>Aqua, Glycerin</td></tr></table>','text/html');
    const p=readUaePage(doc,url)?.products[0];
    expect(p).toMatchObject({originalPrice:null,priceRange:{low:10,high:25},ratingCount:100,reviewCount:null,composition:'Aqua, Glycerin',images:['https://cdn.example.test/a.jpg','https://cdn.example.test/b.jpg']});
  });
});

describe('Amazon.ae currency evidence',()=>{
  const read=(html:string,path='/dp/B0C1234XYZ/')=>readUaePage(new DOMParser().parseFromString(html,'text/html'),'https://www.amazon.ae'+path)?.products[0];
  const json='<script type="application/ld+json">{"@type":"Product","url":"/dp/B0C1234XYZ/","name":"Demo","brand":{"name":"Sample"}}</script>';
  it('fills missing structured fields using a rendered split price',()=>{
    expect(read(json+'<div id="corePrice_feature_div"><span class="a-price a-text-price"><span class="a-offscreen">AED 5000</span></span><span class="a-price"><span class="a-price-whole">4,299.</span><span class="a-price-fraction">95</span></span></div>')).toMatchObject({name:'Demo',brand:'Sample',price:4299.95,currency:'AED'});
  });
  it('reads metadata from content attributes and honors explicit non-default currencies',()=>{
    expect(read('<meta property="og:title" content="Demo"><meta property="og:price:amount" content="12.50"><meta property="og:price:currency" content="USD">')).toMatchObject({name:'Demo',price:12.5,currency:'USD'});
  });
  it('keeps the actual listing price ahead of incomplete structured duplicates',()=>{
    expect(read(json+'<main><div data-component-type="s-search-result" data-asin="B0C1234XYZ"><a href="/dp/B0C1234XYZ"><h2>Demo</h2></a><span class="a-price"><span class="a-offscreen">د.إ ١٬٠٠٠٫٥٠</span></span></div></main>','/s?k=demo')).toMatchObject({price:1000.5,currency:'AED'});
  });
});
