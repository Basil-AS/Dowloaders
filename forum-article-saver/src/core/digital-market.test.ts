import {quickCommerceSnapshot} from './quick-commerce';
import {describe,it,expect} from 'vitest';
import {readUaePage,uaeListingMarket,scanUaeListing} from './uae-marketplaces';
import {scanFastListing} from './fast-listing';
const gg='https://ggsel.net',pl='https://plati.market',pass='00000000-0000-4000-8000-000000000001';
const doc=(html:string)=>new DOMParser().parseFromString('<html><head><title>Example</title></head><body>'+html+'</body></html>','text/html');
const ggCard=(id:string)=>'<div data-testid="card"><a data-testid="card-link" href="/catalog/product/example-'+id+'?track=DO_NOT_EXPORT"></a><img data-testid="card-image" alt="Example" src="https://img.ggsel.net/example.jpg"><div data-testid="card-content"><div class="test_price">от 100 ₽</div><div class="test_description">Example license</div><div data-testid="card-counter">1 000+ продаж</div></div></div>';
const plCard=(id:string)=>'<li class="section-list__item"><a class="card" href="/itm/example/'+id+'"><div class="card-image-wrapper"><span class="caption-semibold color-text-secondary">Example shop</span></div><span class="title-bold color-text-title">200 ₽</span><span class="footnote-medium text-break">Example license</span><span class="footnote-regular color-text-tertiary">Продано 100+</span></a></li>';
describe('digital markets',()=>{
  it('scopes GGsel to its primary category grid and preserves approximate counts',()=>{
    const d=doc('<div data-testid="product-content"><div class="test_productList">'+ggCard('1234567')+ggCard('1234567')+'</div><div data-testid="bottom-goods-cards">'+ggCard('1234568')+'</div></div>');
    expect(uaeListingMarket(gg+'/catalog/example')).toBe('ggsel');
    const p=readUaePage(d,gg+'/catalog/example')!.products;
    expect(p).toHaveLength(1);expect(p[0]).toMatchObject({sku:'1234567',name:'Example license',price:null,displayedPrice:100,displayedPriceBasis:'minimum',purchasesCount:null,purchasesLabel:'1 000+ продаж'});
    expect(scanFastListing(d,gg+'/catalog/example',pass)).toHaveLength(1);
    expect(quickCommerceSnapshot(d,gg+'/catalog/example','listing',true)).toMatchObject({count:1,text:'Example license — от 100 ₽'});
    expect(JSON.stringify(p)).not.toContain('DO_NOT_EXPORT');
  });
  it('scopes Plati to the main item list, not sliders, and deduplicates IDs',()=>{
    const d=doc('<main><div class="swiper">'+plCard('1234568')+'</div><ul id="item_list">'+plCard('1234567')+plCard('1234567')+'</ul></main>');
    expect(uaeListingMarket(pl+'/games/example/123/')).toBe('plati');
    const p=scanUaeListing(d,pl+'/games/example/123/');
    expect(p).toHaveLength(1);expect(p[0]).toMatchObject({sku:'1234567',sellerName:'Example shop',displayedPrice:200,price:null,purchasesCount:null,purchasesLabel:'Продано 100+'});
    expect(scanFastListing(d,pl+'/games/example/123/',pass)).toHaveLength(1);
    expect(quickCommerceSnapshot(d,pl+'/games/example/123/','listing',true)).toMatchObject({count:1,text:'Example license — 200 ₽'});
  });
  it('reads only public GGsel product/option fields and never user form values',()=>{
    const url=gg+'/catalog/product/example-1234567';
    const html='<link rel="canonical" href="'+url+'"><div data-testid="product-page"><h1 data-testid="product-header-title">Example license</h1><div data-testid="product-stats-rating">4.4</div><div data-testid="product-stats-sell-count">123 продаж</div><button data-testid="product-stats-button">456 отзывов</button><form data-testid="product-form"><div><div data-testid="product-form-radio-label">Period</div><div data-testid="product-form-toggle"><button data-testid="toggle-group-toggle" aria-pressed="true">One month</button><button data-testid="toggle-group-toggle" aria-pressed="false">One year</button></div></div><input value="DO_NOT_EXPORT"></form><div data-testid="product-price">500 ₽</div><div data-testid="product-info-section"><div data-testid="seo-text">Public description</div></div><div data-testid="seller-stats"><a data-testid="seller-name" href="/sellers/123456">Example shop</a><span data-testid="rating">4.8</span></div></div>';
    const p=readUaePage(doc(html),url)?.products[0];
    expect(p).toMatchObject({sku:'1234567',displayedPrice:500,displayedPriceBasis:'selected_option',price:null,purchasesCount:123,reviewCount:456,sellerId:'123456',description:'Public description'});
    expect(p?.optionGroups?.[0]?.options).toEqual([{label:'One month',selected:true},{label:'One year',selected:false}]);
    expect(JSON.stringify(p)).not.toContain('DO_NOT_EXPORT');
  });
  it('reads Plati selected public option labels, seller and matching item only',()=>{
    const url=pl+'/itm/example/1234567';
    const html='<link rel="canonical" href="'+url+'"><main><div id="item1234567"><section class="product-details"><h1>Example license</h1><span class="footnote-regular">Продано 100+</span><span class="id_reviews_link">Отзывы 200+</span></section><span id="product_price1">300 ₽</span><span id="product_price2">300 ₽</span><form id="PriceForm"><input type="radio" name="option" id="option1" checked value="DO_NOT_EXPORT"><label for="option1">One month</label><input type="hidden" value="DO_NOT_EXPORT"></form><a id="seller_info_btn1" href="/seller/example/123456/">Example shop</a><div id="description-tab-content"><div class="product-details">Public description</div></div></div></main>';
    const p=readUaePage(doc(html),url)?.products[0];
    expect(p).toMatchObject({sku:'1234567',displayedPrice:300,displayedPriceBasis:'selected_option',price:null,sellerId:'123456',purchasesCount:null,reviewCount:null,description:'Public description'});
    expect(JSON.stringify(p)).not.toContain('DO_NOT_EXPORT');
    expect(readUaePage(doc(html),pl+'/itm/example/1234568')?.products).toEqual([]);
  });
  it('extracts explicit GGsel and Plati public specifications and original discount price without guessing conflicting prices',()=>{
    const ggUrl=gg+'/catalog/product/example-9876543';
    const ggHtml='<link rel="canonical" href="'+ggUrl+'"><div data-testid="product-page"><span data-testid="product-header-category">Подписки</span><h1 data-testid="product-header-title">Pro Pass</h1><div data-testid="product-price">500 ₽</div><div data-testid="product-old-price">750 ₽</div><div data-testid="product-characteristics"><div data-testid="characteristic-item"><span>Регион активации:</span><span>Global</span></div><div data-testid="characteristic-item"><span>Доставка</span><span>Мгновенно</span></div></div></div>';
    const ggItem=readUaePage(doc(ggHtml),ggUrl)?.products[0];
    expect(ggItem).toMatchObject({displayedPrice:500,originalPrice:750,specifications:{'Регион активации':'Global','Доставка':'Мгновенно','Категория':'Подписки'}});

    const plUrl=pl+'/itm/example/9876544';
    const plHtml='<link rel="canonical" href="'+plUrl+'"><main><div id="item9876544"><section class="product-details"><h1>Game Key</h1><dl><dt>Платформа:</dt><dd>Steam</dd><dt>Регион:</dt><dd>CIS</dd></dl></section><span id="product_price1">300 ₽</span><span id="product_price2">350 ₽</span></div></main>';
    const plItem=readUaePage(doc(plHtml),plUrl)?.products[0];
    expect(plItem).toMatchObject({sku:'9876544',price:null,specifications:{'Платформа':'Steam','Регион':'CIS'}});
    expect(plItem?.displayedPrice).toBeUndefined();
  });
});

