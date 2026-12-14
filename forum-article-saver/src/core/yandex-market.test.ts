import {describe,it,expect} from 'vitest';
import {readUaePage,scanUaeListing,uaeListingMarket,uaeProductKey} from './uae-marketplaces';
import {detectMarketplace} from './marketplaces';
import {inspectCommerce,YANDEX_FIELDS} from './commerce-quality';
const origin='https://market.yandex.ru',listing=origin+'/search?text=sample',product=origin+'/card/sample/100000001';
const doc=(body:string)=>new DOMParser().parseFromString('<html><head><title>Example</title></head><body>'+body+'</body></html>','text/html');
const zone=(value:object)=>JSON.stringify(value).replace(/'/g,'&#39;');
const state={oskuId:'100000001',marketSku:'200000001',businessId:'300001',shopId:'400001',price:6000,additionalPrices:[{priceType:'yaBank',priceValue:3000},{priceType:'withDiscount',priceValue:3100}],rating:{rating:'4.4',numReviews:'328',gradesCount:'1273',purchaseCount:'4567',ratingType:'product'},isAvailable:true,stockItemCount:1,sponsored:true,availableDelivery:[{type:'COURIER',dateFrom:'2025-01-03',dateTo:'2025-01-04',address:'DO_NOT_EXPORT'}],account:'DO_NOT_EXPORT'};
const prices='<div data-zone-name="price"><span>Цена с картой Яндекс Пэй</span><span data-auto="snippet-price-current">3\u2006000 ₽</span><span data-auto="snippet-price-old">6 000 ₽</span></div>';
const card=(id='100000001',data=state)=>'<div data-zone-name="productSnippet" data-zone-data=\''+zone({...data,oskuId:id})+'\'><a data-auto="snippet-link" href="/card/sample/'+id+'?tracking=DO_NOT_EXPORT"><span data-auto="snippet-title">Example iron</span></a>'+prices+'<div data-zone-name="pictureGallery"><img src="https://avatars.mds.yandex.net/get-mpic/1/example/600x800?tracking=DO_NOT_EXPORT"></div><span data-auto="text-badge">10 % ПРОМОКОД</span></div>';
const organic=(html:string)=>'<div data-auto="searchOrganic">'+html+'</div>';
describe('Yandex Market adapter',()=>{
  it('detects observed routes and rejects unrelated domains and captcha as listings',()=>{
    expect(detectMarketplace(listing)).toBe('yandexmarket');
    expect(uaeListingMarket(origin+'/category/sample')).toBe('yandexmarket');
    expect(uaeListingMarket(origin+'/showcaptcha')).toBeNull();
    expect(uaeProductKey(product+'?cpc=ignored')).toBe(product);
    expect(uaeProductKey('https://example.test/card/sample/100000001','yandexmarket')).toBeNull();
  });
  it('reads only primary results, exact card identity and distinct price/counter types',()=>{
    const wrong=card().replace('/card/sample/100000001?','/card/sample/100000099?');
    const d=doc(organic(card())+organic(wrong)+card('100000002')+'<section data-auto="searchIncut">'+organic(card('100000003'))+'</section>');
    const r=readUaePage(d,listing)!;
    expect(r.products).toHaveLength(1);
    expect(scanUaeListing(d,listing)).toHaveLength(1);
    const p=r.products[0]!;
    expect(p).toMatchObject({sku:'100000001',marketSku:'200000001',sellerId:'300001',price:null,displayedPrice:3000,displayedPriceBasis:'ya_pay',payPrice:3000,discountPrice:3100,basePrice:6000,originalPrice:6000,currency:'RUB',rating:4.4,ratingCount:1273,reviewCount:328,purchasesCount:4567,sponsored:true,stockCount:1});
    expect(p.deliveries).toEqual([{type:'COURIER',dateFrom:'2025-01-03',dateTo:'2025-01-04'}]);
    expect(p.couponLabels).toEqual(['10 % ПРОМОКОД']);
    expect(inspectCommerce(p,YANDEX_FIELDS).fieldStates).toMatchObject({price:'unknown',payPrice:'present',reviewCount:'present'});
    expect(JSON.stringify(r)).not.toContain('DO_NOT_EXPORT');
  });
  it('reads main detail widget only, preserves card and market SKU, excludes private delivery information',()=>{
    const ld={'@type':'Product',url:product,sku:'200000001',brand:'Example',description:'SEO description',image:'https://avatars.mds.yandex.net/get-mpic/1/example/orig',offers:{price:3000,priceCurrency:'RUB',availability:'https://schema.org/InStock'},aggregateRating:{ratingValue:4.4,ratingCount:1273}};
    const html='<script type="application/ld+json">'+JSON.stringify(ld)+'</script><div data-zone-name="spec"><h1 data-auto="productCardTitle">Example iron</h1><div data-zone-name="rating" data-zone-data=\''+zone({rating:4.4,numGrades:1273,numReviews:328,whose:'business'})+'\'></div></div>'+
      '<div data-apiary-widget-name="@card/DefaultOfferUnified">'+card()+'</div><div data-apiary-widget-name="@card/AboutDescriptionV2"><div data-zone-name="description">Full public description<button>Всё описание</button></div></div>'+
      '<div data-auto="specs-list-minimal"><label><span>Мощность</span><span> </span><span>3000 Вт</span></label></div>'+
      '<div data-auto="shop-info-block"><a data-auto="shop-info-link" href="/business--sample/300001?trace=DO_NOT_EXPORT"><span data-auto="shop-info-title">Example shop</span></a><div data-auto="shop-info-rating"><span class="ds-rating__value">4.8</span></div><div data-auto="trust-block">3 года на Маркете</div></div>'+
      '<div data-auto="snippet-delivery-options"><div data-zone-name="deliveryVariant">Завтра, пункт выдачи <span class="ds-valueLine">0 ₽</span>DO_NOT_EXPORT</div></div><div data-zone-name="questionsLink">30 вопросов</div>'+organic(card('100000099'));
    const p=readUaePage(doc(html),product)?.products[0];
    expect(p).toMatchObject({sku:'100000001',marketSku:'200000001',brand:'Example',description:'Full public description',sellerName:'Example shop',sellerRating:4.8,sellerTenureLabel:'3 года на Маркете',questionsCount:30,reviewCount:328,ratingCount:1273,ratingScope:'unknown',structuredOfferPrice:3000,price:null,detailsStatus:'unconfirmed',specifications:{Мощность:'3000 Вт'}});
    expect(p?.deliveryCosts).toEqual([{type:'OUTLET',amount:0,currency:'RUB'}]);
    expect(JSON.stringify(p)).not.toContain('DO_NOT_EXPORT');
    expect(readUaePage(doc(html.replace('"sku":"200000001"','"sku":"200000002"')),product)?.products).toEqual([]);
  });
  it('does not take an unrelated recommendation or SEO-only page as verified detail',()=>{
    expect(readUaePage(doc('<h1 data-auto="productCardTitle">Example</h1>'+organic(card())),product)?.products).toEqual([]);
  });
});

it('preserves long decimal string IDs without rounding or truncating',()=>{
  const long='900719925474099321';
  const d=doc(organic(card(long)));
  const p=readUaePage(d,listing)?.products[0];
  expect(p?.sku).toBe(long);
  expect(uaeProductKey(origin+'/card/sample/'+long)).toBe(origin+'/card/sample/'+long);
  const wrong=card(long).replace('"oskuId":"'+long+'"','"oskuId":"900719925474099322"');
  expect(readUaePage(doc(organic(wrong)),listing)?.products).toEqual([]);
});
