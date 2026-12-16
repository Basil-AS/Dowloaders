import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { aliKind, aliListingSource, aliPageKey, aliProductId, aliStoreId, captureAli, formatAli, hasAliDetails, completeAliProduct, aliRequestMismatch, inspectAliRequest, inspectAliDocument, mergeAliProducts, mergeAliSellers, parseAliProduct } from './aliexpress';

const productId='5550000000001', sku='5550000000002', storeId='5550000003';
const url=new URL('https://aliexpress.ru/item/'+productId+'.html?sku_id='+sku+'&spm=PRIVATE_TOKEN');
const storeUrl=new URL('https://aliexpress.ru/store/'+storeId+'?session=PRIVATE_TOKEN');
const el=(cls:string,value:string,tag='div')=>'<'+tag+' class="'+cls+'__fixture">'+value+'</'+tag+'>';
const data=(doc:Document,widgets:unknown[])=>{
  const script=doc.createElement('script');script.type='application/json';script.id='__AER_DATA__';
  script.textContent=JSON.stringify({widgets:[{widgetId:'bx/Container/1',children:widgets}],extParams:{userId:'PRIVATE_USER',cookie:'PRIVATE_COOKIE'}});
  doc.body.append(script);
};
function product(){
  const doc=new Window().document as unknown as Document;
  const store={name:'Sample Official Store',url:'https://aliexpress.ru/store/'+storeId,id:'123456789',
    subscribersCount:'20565',positiveReviews:{percentages:91.49},stats:[{type:1,value:'4,7',description:'4K отзывов оставлено на 73 товара'},{type:0,value:'4 542',description:'Заказа отправлено за 4 года'}],
    description:'Входит в топ 1% лучших на AliExpress',totalGoodsFormatted:'73 goods'};
  doc.body.innerHTML=el('HazeProductDescription_HazeProductDescription__name','Sample phone','h1')+
    el('HazeProductDescription_HazeProductDescription__ratingWrap','4,7')+
    el('HazeProductDescription_HazeProductDescription__anchorLink','556 отзывов','a')+
    el('HazeProductDescription_HazeProductDescription__buyCounter','1 602 купили')+
    el('HazeProductPrice_SnowPrice__container',
      el('HazeProductPrice_SnowPrice__mainM','51 517 ₽')+
      el('HazeProductPrice_SnowPrice__priceWithCoupon','51 432 ₽')+
      el('HazeProductPrice_SnowPrice__priceWithCouponSubText','взять купон на 85 ₽')+
      el('HazeProductPrice_SnowPrice__tooltipBox','Купон -85 ₽ применится при оплате, действует до 31 декабря')+
      el('HazeProductPrice_SnowPrice__secondPrice','92 939 ₽')+
      el('HazeProductPrice_SnowPrice__discountPercent','-45%')+
      el('HazeProductPrice_SnowPrice__flashSale','Скидка дня'+el('HazeProductPrice_SnowPrice__flashSaleTimer','65:53:48'))+
      el('HazeProductPrice_SnowPrice__blockPromoTags','Осталось 15 шт.'))+
    el('HazeProductPrice_HazeProductPrice__customsFee','Таможенная пошлина ≈5 865 ₽')+
    el('RedStoreInfo_Header__wrapper',el('RedStoreInfo_Header__title','Sample Official Store')+el('RedStoreInfo_Tag__container','official')+el('RedStoreInfo_Tag__container','в топе'))+
    el('RedProductDelivery_DeliveryMethodItem__item',el('RedProductDelivery_DeliveryMethodItem__datePrice','15–18 декабря '+el('RedProductDelivery_DeliveryMethodItem__groupName','в пункт выдачи')+el('RedProductDelivery_DeliveryMethodItem__price','Бесплатно'))) +
    el('SnowProductContent_SnowProductContent__content','<p>Text of the product.</p><p>Second paragraph.</p><script>PRIVATE_SCRIPT</script>')+
    el('HazeProductCharacteristics_ProductCharacteristicsItem__item',el('HazeProductCharacteristics_ProductCharacteristicsItem__nameContainer',el('HazeProductCharacteristics_ProductCharacteristicsItem__name','Название бренда'))+'<a>Sample</a>')+
    el('SnowSku_SkuPropertyItem__propNameWrap','Цвет: Black')+
    el('haze-coupon_HazeCoupon__container',el('haze-coupon_HazeCoupon__priceText','-85 ₽')+el('haze-coupon_HazeCoupon__description','При заказе от 16 985 ₽')+el('haze-coupon_HazeCoupon__timeText','до 31 декабря'))+
    el('GlowReviewsProductRating_AdditionalSection__additionalSection',[5,4,3,2,1].map(n=>el('GlowReviewsProductRating_StarGroup__starGroup',Array.from({length:n},()=>el('GlowReviewsProductRating_StarGroup__starActive','')).join(''))).join('')+[486,35,6,5,24].map(n=>el('GlowReviewsProductRating_GradeCount__gradeCountValue',String(n))).join(''))+
    '<aside>PRIVATE_ADDRESS_NOT_FOR_EXPORT</aside>';
  data(doc,[{widgetId:'bx/GlowAsyncProductContextWidget/0.16.0',props:{id:productId,activeSkuId:sku,name:'Sample phone',price:null,reviews:'0'}},
    {widgetId:'bx/SnowStoreContextWidget/0.0.1',props:store}]);
  return doc;
}
function shop(){
  const doc=new Window().document as unknown as Document;
  doc.body.innerHTML=el('ShopInfo_ShopInfo__root',el('ShopInfo_ShopInfo__title','Sample Store')+el('ShopInfo_Tag__container','official')+el('ShopInfo_Tag__container','в топе'));
  data(doc,[{widgetId:'bx/SnowShopContext/1.21.0',props:{id:'345678',name:'Sample Store',shopType:'official',sellerId:'123456789',shopCreateDate:'09.11.2022',countryCode:'HK',subsCount:'20565',
    sellerStats:{productsRating:4.7,sellerRating:91.49,deliveredOrdersCount:'4542',productsCount:73,averageShippingTimeDays:1,reviewsCount:3631,sellerProductsRatings:[{star:5,count:3116},{star:4,count:206},{star:3,count:91},{star:2,count:31},{star:1,count:187}]}}}]);
  return doc;
}
describe('AliExpress.ru saved-page widget shapes',()=>{
  it('extracts distinct prices, counts, coupon conditions, duty, delivery, specifications and store context',()=>{
    const c=captureAli(product(),url)!;
    expect(c.products).toHaveLength(1);
    expect(c.products[0]).toMatchObject({id:productId,skuId:sku,title:'Sample phone',price:51517,couponPrice:51432,
      couponAmount:85,originalPrice:92939,discountPercent:45,stockCount:15,stockSource:'promotion',customsPayment:5865,customsApproximate:true,
      rating:4.7,ordersCount:1602,reviewCount:556,brand:'Sample',storeId,
      characteristics:[{name:'Название бренда',value:'Sample'}],selectedOptions:[{name:'Цвет',value:'Black'}],
      deliveries:[{method:'в пункт выдачи',etaText:'15–18 декабря',price:0,free:true}],
      coupons:[{amount:85,minimumOrder:16985,expiresText:'до 31 декабря'}],
      ratingsDistribution:[{stars:5,count:486},{stars:4,count:35},{stars:3,count:6},{stars:2,count:5},{stars:1,count:24}]});
    expect(c.products[0]?.description).toContain('Second paragraph.');
    expect(c.sellers[0]).toMatchObject({storeId,official:true,top:true,productRating:4.7,sellerRatingPercent:91.49,deliveredOrders:4542,subscribers:20565,tenureText:'за 4 года',productCount:73});
    const json=JSON.parse(formatAli(c.products,c.sellers,'json'));
    expect(json.products[0]).toMatchObject({priceWithCustoms:57382,couponPriceWithCustoms:57297});
    expect(JSON.stringify(json)).not.toMatch(/PRIVATE_/);
    expect(formatAli(c.products,c.sellers,'md')).toContain('Таможенная пошлина');
  });
  it('merges exact storefront statistics with product context by public store ID',()=>{
    const p=captureAli(product(),url)!;
    const s=captureAli(shop(),storeUrl,false,new Date('2026-12-07T12:00:00Z'))!;
    expect(s.sellers[0]).toMatchObject({storeId,joinedAt:'2022-11-09',name:'Sample Store',deliveredOrders:4542,reviewsCount:3631,averageShippingDays:1,productCount:73,subscribers:20565,countryCode:'HK'});
    const merged=mergeAliSellers(mergeAliSellers(p.sellers,s.sellers),p.sellers);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({name:'Sample Store',joinedAt:'2022-11-09',reviewsCount:3631,topDescription:'Входит в топ 1% лучших на AliExpress'});
    expect(merged[0]?.aliases).toEqual(['Sample Official Store','Sample Store']);
    expect(merged[0]?.ratingsDistribution).toHaveLength(5);
  });
  it('collects only main listing cards, retains SKU variants, and upgrades previews without overwriting full data',()=>{
    const doc=new Window().document as unknown as Document;
    const card=(id:string,skuId:string)=>'<a class="SnowSearchProductFeed_List__universalSnippetLink__fixture" href="/item/'+id+'.html?sku_id='+skuId+'&spm=PRIVATE_TOKEN"><div>51 517 ₽</div><div>51 432 ₽ с купоном</div><div title="Sample phone">Sample phone</div><div>4.7</div><div>1 602 купили</div><div title="до 10 дней, бесплатно">до 10 дней, бесплатно</div></a>';
    doc.body.innerHTML=el('SnowSearchProductFeed_List__grid',card(productId,sku)+card(productId,'5550000000099')+card(productId,sku))+'<aside>'+card('5550000000999',sku)+'</aside>';
    const list=captureAli(doc,new URL('https://aliexpress.ru/wholesale?SearchText=phone&searchInfo=PRIVATE_TOKEN'),true)!;
    expect(list.products).toHaveLength(2);
    expect(list.products[0]).toMatchObject({source:'listing',price:51517,couponPrice:51432,ordersCount:1602,description:null,reviewCount:null});
    expect(list.products[0]?.deliveries[0]).toMatchObject({etaText:'до 10 дней',free:true});
    const full=captureAli(product(),url)!;
    const merged=mergeAliProducts(mergeAliProducts(list.products,full.products),list.products);
    expect(merged).toHaveLength(2);
    expect(merged.find(p=>p.skuId===sku)?.description).toContain('Text of the product.');
    expect(merged.find(p=>p.skuId==='5550000000099')?.source).toBe('listing');
    expect(JSON.stringify(list)).not.toContain('PRIVATE_TOKEN');
  });
  it('discovers all eighteen loaded main-grid cards without relying on title attributes; keeps decimal sale prices',()=>{
    const doc=new Window().document as unknown as Document;
    const link=(i:number,body:string)=>'<a href="/item/'+([7,10].includes(i)?'1_':'')+(5550000000100+i)+'.html?sku_id='+sku+'">'+body+'</a>';
    const cards=Array.from({length:18},(_,i)=>link(i,i===1?'<s>6 229 ₽</s><span>-25%</span><strong>4 672 ₽</strong><h3>Sample display replacement</h3>':
      i===7?'<div data-type="text">6 744,19 ₽</div><div style="text-decoration: line-through" data-type="text">13 488,39 ₽</div><div>-50%</div><h2>Sample metal case</h2>':
      i===10?'<div>86 321,67 ₽</div><div>129 999 ₽</div><div>-34%</div><h2>Sample 1 TB phone</h2><div title="до 10 дней, от 479 ₽">до 10 дней, от 479 ₽</div>':
      i===12?'<img alt="">':
      '<span>51 432 ₽</span><span>с купоном</span><div>51 517 ₽</div><h2>Sample phone '+i+'</h2>')).join('');
    doc.body.innerHTML=el('SnowSearchProductFeed_List__grid',cards+link(0,'<img alt="Duplicate">'))+'<aside>'+link(80,'<h2>Recommendation</h2>')+'</aside>';
    const c=captureAli(doc,new URL('https://aliexpress.ru/wholesale?SearchText=sample&page=1&searchInfo=PRIVATE_TOKEN'),true)!;
    expect(c.products).toHaveLength(18);
    expect(c.products[1]).toMatchObject({price:4672,originalPrice:6229,discountPercent:25});
    expect(c.products[7]).toMatchObject({id:'1_5550000000107',price:6744.19,originalPrice:13488.39,discountPercent:50});
    expect(c.products[10]).toMatchObject({id:'1_5550000000110',price:86321.67,originalPrice:129999,discountPercent:34,deliveries:[{price:null,priceText:'от 479 ₽'}]});
    expect(aliProductId(c.products[7]!.url)).toBe('1_5550000000107');
    expect(c.products[0]).toMatchObject({price:51517,couponPrice:51432});
    expect(c.products[12]?.title).toContain('5550000000112');
    expect(c.pageKey).toContain('SearchText=sample');
    expect(c.pageKey).toContain('page=1');
    expect(JSON.stringify(c)).not.toContain('PRIVATE_TOKEN');
    expect(captureAli(doc,new URL('https://aliexpress.ru/wholesale?SearchText=sample&page=2'),true)?.pageKey).not.toBe(c.pageKey);
  });
  it('reads namespaced product URLs without dropping the prefix or confusing widget IDs',()=>{
    const prefixed=new URL('https://aliexpress.ru/item/1_'+productId+'.html?sku_id='+sku);
    expect(aliKind(prefixed)).toBe('product');
    const doc=product();
    expect(parseAliProduct(doc,prefixed)).toMatchObject({id:'1_'+productId,skuId:sku,url:prefixed.href,price:51517});
    expect(parseAliProduct(doc,new URL('https://aliexpress.ru/item/1_5550000000099.html'))).toBeNull();
  });
  it('rejects off-domain and stale product identity, missing customs/coupons remain unknown',()=>{
    expect(aliKind('https://aliexpress.ru.evil.invalid/item/5550000000001.html')).toBeNull();
    expect(parseAliProduct(product(),new URL('https://aliexpress.ru/item/5550000000011.html'))).toBeNull();
    const doc=product();doc.querySelector('[class*="__customsFee__"]')?.remove();
    doc.querySelector('[class*="__priceWithCoupon__"]')?.remove();
    expect(parseAliProduct(doc,url)).toMatchObject({customsPayment:null,couponPrice:null});
  });
});

it('recognizes the HTTP 200 SSR shell found in all three December 8 HAR responses',()=>{
  const doc=new Window().document as unknown as Document;
  doc.body.innerHTML='<h1 class="HazeProductDescription_HazeProductDescription__name__fixture">Sample phone</h1><div class="HazeProductPrice_Skeleton__root__fixture"></div>';
  data(doc,[{widgetId:'bx/GlowAsyncProductContextWidget/0.16.0',props:{id:productId,activeSkuId:sku,name:'Sample phone',price:null,description:'',characteristics:[],skuInfo:null,delivery:null}}]);
  expect(hasAliDetails(parseAliProduct(doc,url)!)).toBe(false);
  expect(inspectAliDocument(doc,url)).toMatchObject({diagnostic:{code:'HTML_SHELL',skeleton:true,context:true,price:false,description:false,characteristics:false}});
  expect(inspectAliDocument(product(),url)).toMatchObject({diagnostic:{code:'OK',price:true}});
  expect(inspectAliDocument(doc,new URL('https://aliexpress.ru/item/'+productId+'.html?sku_id=999'))).toMatchObject({diagnostic:{code:'SKU_MISMATCH'}});
  doc.title='Captcha';
  expect(inspectAliDocument(doc,url)).toMatchObject({blocked:true,diagnostic:{code:'VERIFICATION'}});
  doc.title='429 Too Many Requests';
  expect(inspectAliDocument(doc,url)).toMatchObject({blocked:true,diagnostic:{code:'VERIFICATION'}});
});


describe('AliExpress store and SEO category catalogs (December 2026 public DOM shape)',()=>{
  const category='https://aliexpress.ru/category/327/mobile-phones/f/model=nubia-z80-ultra';
  const store='https://aliexpress.ru/store/1102423707';
  const card=(id:string)=>'<a class="RedSeoProductFeed_List__universalSnippetLink__fixture" href="/item/'+id+'.html?shpMethod=free&sku_id='+sku+'"><div data-type="PartWrap-Text">51 432 ₽ с купоном</div><div data-type="PartWrap-Text">51 517 ₽</div><div data-type="PartWrap-Text">4.7</div><div data-type="PartWrap-Text">1 602 купили</div><div data-type="PartWrap-Text">Sample smartphone '+id+'</div><div data-type="PartWrap-Text">до 10 дней, бесплатно</div></a>';
  it('accepts SEO filter paths and encoded names, preserving page identity but not tracking',()=>{
    expect(aliKind(category)).toBe('listing');
    expect(aliListingSource(category)).toBe('category');
    expect(aliKind('https://aliexpress.ru/category/327/mobile-phones/f/%D0%9D%D1%83%D0%B1%D0%B8%D1%8F')).toBe('listing');
    expect(aliKind('https://aliexpress.ru/category/327/mobile-phones/f/%2Fprivate')).toBeNull();
    expect(aliKind('https://aliexpress.ru/category/327/mobile-phones/f/%XX')).toBeNull();
    expect(aliKind('https://aliexpress.ru.example/category/327/mobile-phones')).toBeNull();
    const key=aliPageKey(category+'?brandValueIds=1609-23954&pvid=SECRET&g=y&page=1&searchInfo=SECRET&spm=SECRET');
    expect(key).toContain('brandValueIds=1609-23954');
    expect(key).not.toContain('SECRET');
    expect(key).not.toBe(aliPageKey(category+'?brandValueIds=1609-23954&g=y&page=2'));
    expect(aliKind(store+'?g=true&page=1')).toBe('store');
    expect(aliListingSource(store)).toBe('store');
    expect(aliPageKey(store+'?g=true&page=1&spm=SECRET')).not.toBe(aliPageKey(store+'?g=true&page=2'));
    expect(aliStoreId(store+'?g=true&page=2')).toBe('1102423707');
    expect(aliPageKey(store+'?g=true&page=1&spm=SECRET')).not.toContain('SECRET');
    expect(aliListingSource('https://aliexpress.ru/wholesale?SearchText=phone')).toBe('search');
  });
  it('collects six category cards including coupon and SKU while excluding other grids',()=>{
    const doc=new Window().document as unknown as Document;
    doc.head.innerHTML='<link rel="canonical" href="'+category+'">';
    const ids=Array.from({length:6},(_,i)=>String(5550000000100+i));
    const grid='<div class="red-snippet_RedSnippet__grid__fixture RedSeoProductFeed_List__grid__fixture RedSeoProductFeed_List__redGrid__fixture">'+ids.map(card).join('')+card(ids[0]!)+'</div>';
    doc.body.innerHTML=grid+el('SnowSearchProductFeed_List__grid',card('5550000000900'))+'<aside>'+card('5550000000901')+'</aside>';
    const c=captureAli(doc,new URL(category+'?page=1'),true)!;
    expect(c.products.map(p=>p.id)).toEqual(ids);
    expect(c.products[0]).toMatchObject({source:'listing',skuId:sku,title:'Sample smartphone '+ids[0],price:51517,couponPrice:51432,rating:4.7,ordersCount:1602,storeId:null});
    expect(captureAli(doc,new URL(category),false)?.products).toEqual([]);
    expect(captureAli(doc,new URL(category.replace('/327/','/328/')),true)).toBeNull();
    expect(captureAli(doc,new URL('https://aliexpress.ru/category/327/mobile-phones/f/%D0%9D%D1%83%D0%B1%D0%B8%D1%8F'),true)?.products.length).toBe(6);
    doc.head.innerHTML='<link rel="canonical" href="https://aliexpress.ru/category/327/mobile-phones">';
    expect(captureAli(doc,new URL(category),true)?.products.length).toBe(6);
    doc.body.innerHTML=el('SnowSearchProductFeed_List__grid',card(ids[0]!));
    expect(captureAli(doc,new URL(category),true)?.products.length).toBe(1);
  });
  it('collects 20 store products and one seller, keeps store identity across pages and upgrades previews',()=>{
    const doc=new Window().document as unknown as Document;
    doc.head.innerHTML='<link rel="canonical" href="'+store+'">';
    const ids=Array.from({length:20},(_,i)=>String(5550000000200+i));
    doc.body.innerHTML=el('CustomSearchProductFeed_List__grid',ids.map(card).join(''))+el('RedSeoProductFeed_List__grid',card('5550000000999'));
    data(doc,[{widgetId:'bx/SnowShopContext/1.21.0',props:{id:'7312975',name:'Sample Store',shopUrl:store,shopCreateDate:'09.11.2022',shopType:'official',sellerStats:{sellerRating:91.49,reviewsCount:3631}}}]);
    const a=captureAli(doc,new URL(store+'?g=true&page=1'),true)!;
    expect(a.products.map(p=>p.id)).toEqual(ids);
    expect(a.products.every(p=>p.storeId==='1102423707')).toBe(true);
    expect(a.sellers[0]).toMatchObject({storeId:'1102423707',name:'Sample Store',joinedAt:'2022-11-09',url:store});
    expect(captureAli(doc,new URL(store),false)?.products).toEqual([]);
    const grid=doc.querySelector('[class*="CustomSearchProductFeed_List__grid__"]')!;
    grid.innerHTML=card(ids[0]!)+card('5550000000500');
    const b=captureAli(doc,new URL(store+'?g=true&page=2'),true)!;
    expect(b.pageKey).not.toBe(a.pageKey);
    expect(mergeAliProducts(a.products,b.products)).toHaveLength(21);
    expect(mergeAliSellers(a.sellers,b.sellers)).toHaveLength(1);
  });
});

it('allows a verified default SKU or trusted canonical host alias, never another product or explicit variant',()=>{
  const base='https://aliexpress.ru/item/'+productId+'.html';
  const alias=base.replace('://', '://www.');
  expect(aliRequestMismatch(base,alias+'?sku_id='+sku)).toBeNull();
  const r=inspectAliRequest(product(),base,alias+'?sku_id='+sku);
  expect(r.capture?.pageKey).toBe(base);
  expect(r.capture?.products[0]?.skuId).toBe(sku);
  expect(aliRequestMismatch(base+'?sku_id='+sku,base+'?sku_id=999')).toBe('SKU_MISMATCH');
  expect(inspectAliRequest(product(),base+'?sku_id='+sku,base)).toMatchObject({capture:{pageKey:base+'?sku_id='+sku}});
  expect(inspectAliRequest(product(),base+'?sku_id=999',base)).toMatchObject({diagnostic:{code:'SKU_MISMATCH'}});
  expect(aliRequestMismatch(base,base.replace(productId,'5550000009999'))).toBe('IDENTITY_MISMATCH');
  expect(aliRequestMismatch(base,'https://evil.test/item/'+productId+'.html')).toBe('REDIRECTED');
});
it('marks price-only captures partial and reads bounded inert widget text without scripts',()=>{
  const doc=new Window().document as unknown as Document;
  doc.body.innerHTML=el('HazeProductPrice_SnowPrice__container',el('HazeProductPrice_SnowPrice__mainM','1 234 ₽'));
  data(doc,[{widgetId:'bx/GlowAsyncProductContextWidget/1',props:{id:productId,activeSkuId:sku,name:'Phone',description:'',characteristics:[]}}]);
  expect(inspectAliDocument(doc,url)).toMatchObject({diagnostic:{code:'PARTIAL',price:true,description:false,characteristics:false}});
  expect(completeAliProduct(parseAliProduct(doc,url)!)).toBe(false);
  doc.querySelector('#__AER_DATA__')?.remove();
  data(doc,[{widgetId:'bx/GlowAsyncProductContextWidget/1',props:{id:productId,activeSkuId:sku,name:'Phone',description:'<p>Safe details</p><script>PRIVATE_SCRIPT</script>',characteristics:[{name:'Вес с упаковкой, г',value:'750'}]}}]);
  const full=inspectAliDocument(doc,url);
  expect(full.diagnostic?.code).toBe('OK');
  expect(full.capture?.products[0]).toMatchObject({description:'Safe details',characteristics:[{name:'Вес с упаковкой, г',value:'750'}]});
});

it('repairs stored duplicates without dropping distinct SKU variants or richer metadata',()=>{
  const p=captureAli(product(),url)!.products[0]!;
  const second={...p,skuId:'5550000000009',url:'https://aliexpress.ru/item/'+p.id+'.html?sku_id=5550000000009'};
  const repeat={...p,source:'listing' as const,description:null};
  expect(mergeAliProducts([p,repeat,second],[])).toEqual([p,second]);
  expect(mergeAliProducts([p,second],[{...p,price:123}]).map(x=>[x.skuId,x.price])).toEqual([[p.skuId,123],[second.skuId,second.price]]);
});

