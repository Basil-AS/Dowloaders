import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { formatOzonProducts, formatOzonProductsFile, mergeOzonProduct, ozonSku, parseOzonProduct } from './ozon';

const examples = [
  ['2608376481',496,551,4.9,206309,'KARIDMIT',4.9,9],
  ['4934846564',362,369,4.8,3911,'Ozon fresh',null,5],
  ['5987907020',104245,109376,5,2,'Brand Store',4.9,44],
  ['1901543229',791,896,4.9,2366,'Яндекс Фабрика',4.9,16],
  ['1178707479',171,182,4.9,16777,'Ahmad Tea',4.9,11],
  ['1618457656',501,509,4.9,168686,'Ozon fresh',null,8],
  ['1870455768',1391,1434,4.9,391545,'Ozon Россия',4.9,12],
  ['287291675',95,102,5,142712,'Рельеф-Центр',4.9,7],
  ['5937811854',14327,14982,5,5,'Warm Wind',4.9,28],
  ['2873857743',304,309,4.9,30072,'Ozon fresh',null,10],
  ['2308575872',599,665,4.9,82385,'Бьютолоджи',4.9,9],
] as const;

function fixture(row: typeof examples[number] = examples[2]) {
  const [sku, card, price, rating, reviews, seller, sellerRating, specCount] = row;
  const doc = new Window().document as unknown as Document;
  const url = new URL('https://www.ozon.ru/product/item-' + sku + '/?at=tracking');
  const ld = doc.createElement('script'); ld.type = 'application/ld+json';
  ld.textContent = JSON.stringify({ '@type': 'Product', sku, url: url.href, name: 'Product ' + sku, description: 'Description', aggregateRating: { ratingValue: String(rating), reviewCount: String(reviews) }, offers: { price: String(price), priceCurrency: 'RUB' }, additionalProperty: Array.from({length:specCount}, (_,i) => ({name:'Spec '+i,value:['Value '+i]})) });
  doc.body.append(ld);
  const state = (name: string, value: unknown) => {
    const el = doc.createElement('div'); el.id = 'state-' + name + '-123-default-1'; el.setAttribute('data-state', JSON.stringify(value)); doc.body.append(el); return el;
  };
  state('webProductMainWidget', {sku});
  state('webPrice', {cardPrice:card.toLocaleString('ru-RU')+' ₽',price:price.toLocaleString('ru-RU')+' ₽',lexemes:{withOzonCard:'С банками'},isAvailable:true});
  state('webCurrentSeller',{sellerCell:{centerBlock:{title:{text:seller}}},rating:sellerRating===null?undefined:{title:{text:String(sellerRating)}},trustFactors:[{title:{text:'Заказы'},badge:{text:'977'}}]});
  return {doc,url,state};
}
describe('Ozon product extraction', () => {
  for (const row of examples) it('reads SKU ' + row[0] + ' using minimized HAR field shapes', () => {
    const {doc,url} = fixture(row);
    const p = parseOzonProduct(doc,url)!;
    expect(p).toMatchObject({sku:row[0],cardPrice:row[1],price:row[2],rating:row[3],reviewCount:row[4],cardPriceLabel:'С банками',seller:{name:row[5],rating:row[6],tenure:null},composition:null});
    expect(p.characteristics).toHaveLength(row[7]);
    expect(p.url).not.toContain('?');
  });
  it('extracts public premium merchant metrics and delivery from HTML without account data', () => {
    const { doc, url, state } = fixture();
    // Replace the initial seller state instead of constructing invalid duplicate IDs.
    doc.querySelector('[id^="state-webCurrentSeller-"]')?.remove();
    state('webCurrentSeller', {
      sellerCell: { centerBlock: { title: { text: 'Example Shop' } } },
      rating: { title: { text: '4,8' } },
      trustFactors: [
        {title: {text:'Заказов'}, badge: {text:'337 K'}},
        {title: {text:'Работает с Ozon'}, badge: {text:'1 год'}},
        {title: {text:'Средняя оценка товаров'}, badge: {text:'4,9 из 5'}},
        {title: {text:'Количество отзывов'}, badge: {text:'138 K'}},
      ],
    });
    const sellerInfo = doc.createElement('section');
    sellerInfo.setAttribute('data-widget','webCurrentSeller');
    sellerInfo.textContent = 'Premium магазин. Это крупный магазин, который прошёл специальную проверку. Покупатели высоко оценивают качество товаров.';
    doc.body.append(sellerInfo);
    const delivery = doc.createElement('div');
    delivery.setAttribute('data-widget','webDelivery');
    delivery.textContent = 'Пункты выдачи Ozon С 10 декабря Входит в заказ | Адрес: PRIVATE_ADDRESS_NOT_FOR_EXPORT';
    doc.body.append(delivery);
    const p = parseOzonProduct(doc,url)!;
    expect(p.seller).toMatchObject({
      name:'Example Shop', premium:true, premiumDescription: expect.stringContaining('специальную проверку'), orders:'337 K', ordersCount:337000, tenure:'1 год',
      reviewCount:138000, productAverageRating:4.9,
    });
    expect(p.deliveries).toMatchObject([{
      method:'Пункты выдачи Ozon', etaText:'С 10 декабря', costText:'Входит в заказ',
      cost:null, includedInOrder:true, locationDependent:true,
    }]);
    const exported = JSON.parse(formatOzonProducts([p],'json'));
    expect(exported.schemaVersion).toBe(2);
    expect(exported.sellers).toHaveLength(1);
    expect(exported.sellers[0].ordersCount).toBe(337000);
    expect(exported.products[0].seller).toBeUndefined();
    expect(exported.products[0].sellerId).toBe(exported.sellers[0].id);
    expect(JSON.stringify(exported)).not.toContain('PRIVATE_ADDRESS_NOT_FOR_EXPORT');
    expect(JSON.stringify(exported)).not.toContain('Адрес:');
  });
  it('reads shop name, age, reputation, purchase counts and reviews from visible HTML when seller state is absent', () => {
    const {doc,url}=fixture();
    doc.querySelector('[id^="state-webCurrentSeller-"]')?.remove();
    const seller=doc.createElement('div');
    seller.setAttribute('data-widget', 'webCurrentSeller');
    seller.innerHTML = '<a href="/seller/example-123/">Sample Shop</a> Premium магазин ' +
      'Заказов 337 K Работает с Ozon 1 год Средняя оценка товаров 4,9 из 5 Количество отзывов 138 K';
    doc.body.append(seller);
    const stats=doc.createElement('div');
    stats.setAttribute('data-widget','webProductStats');
    stats.textContent='Купили 1,3 тыс. Вопросов 12';
    doc.body.append(stats);
    const p=parseOzonProduct(doc,url)!;
    expect(p.seller?.name).toBe('Sample Shop');
    expect(p.seller?.url).toBe('https://www.ozon.ru/seller/example-123/');
    expect(p.seller?.premium).toBe(true);
    expect(p.seller?.ordersCount).toBe(337000);
    expect(p.seller?.reviewCount).toBe(138000);
    expect(p.seller?.tenure).toBe('1 год');
    expect(p.seller?.productAverageRating).toBe(4.9);
    expect(p.purchasesCount).toBe(1300);
    expect(p.questionsCount).toBe(12);
  });
  it('integrates displayed customs quote into product, export and price-change merge', () => {
    const {doc,url}=fixture(examples[0]);
    const surcharge=doc.createElement('div');
    surcharge.setAttribute('data-widget','webIconWithText');
    surcharge.innerHTML='<a href="/modal/customs-duty?product_id=2608376481&at=PRIVATE_TOKEN">' +
      '<span>~4\u202f132\u202f₽ доплата за\u00a0таможенный\u00a0платёж</span></a>';
    doc.body.append(surcharge);
    const p=parseOzonProduct(doc,url)!;
    expect(p.customsPayment).toMatchObject({
      amountRub:4132, approximate:true, detailsUrl:'https://www.ozon.ru/modal/customs-duty?product_id=2608376481',
    });
    expect(p.globalDelivery).toBe(true);
    const json=JSON.parse(formatOzonProducts([p],'json'));
    expect(json.products[0].customsPayment.amountRub).toBe(4132);
    expect(json.products[0].seller).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain('PRIVATE_TOKEN');
    const md=formatOzonProducts([p],'md');
    expect(md).toContain('Доплата за таможенный платёж');
    expect(md.replace(/[\u00a0\u202f\u2009]/g, ' ')).toContain('4 132');
    const next={...p,price:p.price!+1,customsPayment:null};
    expect(mergeOzonProduct(p,next).customsPayment).toBeNull();
  });
  it('exports TXT without Markdown markers while preserving product identity and links', () => {
    const {doc,url}=fixture(examples[0]);
    const product={...parseOzonProduct(doc,url)!,url:'https://www.ozon.ru/product/item_name_123/'};
    const txt=formatOzonProducts([product],'txt');
    expect(txt).toContain(product.title);
    expect(txt).toContain('Артикул: '+product.sku);
    expect(txt).toContain(product.url);
    expect(txt).not.toMatch(/^#{1,6}\s/m);
    expect(txt).not.toContain('**');
    expect(txt).not.toMatch(/\[[^\]]+\]\([^)]+\)/);
  });
  it('deduplicates sellers across products while preserving distinct product ratings', () => {
    const a=fixture(examples[0]), b=fixture(examples[0]);
    const one=parseOzonProduct(a.doc,a.url)!;
    const two={...parseOzonProduct(b.doc,b.url)!, sku:'another',title:'Second',url:'https://www.ozon.ru/product/second-123/'};
    one.seller={...one.seller!,sellerId:'100001'};
    two.seller={...two.seller!,sellerId:'100001'};
    const json=JSON.parse(formatOzonProducts([one,two],'json'));
    expect(json.sellers).toHaveLength(1);
    expect(json.products[0].sellerId).toBe(json.products[1].sellerId);
    expect(json.products[0].seller).toBeUndefined();
    expect(json.products[1].seller).toBeUndefined();
    expect(formatOzonProducts([one,two],'md')).toContain('## Продавцы (1)');
  });
  it('collects nested and visible product characteristics without dropping groups', () => {
    const {doc,url,state}=fixture();
    state('webFullCharacteristics', {sections:[
      {title:'Materials',items:[{title:{text:'Корпус'},values:['Алюминий','Сталь']}]},
    ]});
    const section=doc.createElement('section');
    section.id='section-characteristics-extra';
    section.innerHTML='<table><tr><th>Напряжение</th><td>220 В</td></tr></table>';
    doc.body.append(section);
    const p=parseOzonProduct(doc,url)!;
    expect(p.characteristics).toEqual(expect.arrayContaining([
      {name:'Корпус',values:['Алюминий','Сталь']},
      {name:'Напряжение',values:['220 В']},
    ]));
  });
  it('captures real-style variant options, offer count and number of product questions', () => {
    const {doc,url,state}=fixture();
    state('webAspects',{aspects:[{aspectName:'Цвет',variants:[
      {sku:'5987907020',price:104245,availability:'inStock',active:true,data:{searchableText:'Blue'}},
      {sku:'5987907021',price:105200,availability:'outOfStock',data:{searchableText:'Red'}},
    ]}]});
    state('webBestSeller',{count:'21'});
    state('webQuestionCount',{text:'176 вопросов'});
    const p=parseOzonProduct(doc,url)!;
    expect(p.variants).toMatchObject([
      {aspect:'Цвет',sku:'5987907020',value:'Blue',price:104245,available:true,selected:true},
      {aspect:'Цвет',sku:'5987907021',value:'Red',price:105200,available:false,selected:false},
    ]);
    expect(p.variants?.every(v=>v.priceBasis==='unknown'&&v.observedAt===p.capturedAt&&v.currency===null)).toBe(true);
    expect(p.alternativeOffersCount).toBe(21);
    expect(p.questionsCount).toBe(176);
    const json=JSON.parse(formatOzonProducts([p],'json'));
    expect(json.products[0].variants).toHaveLength(2);
  });
  it('reads shop Premium icon, public subscriber count and lifetime orders from product widget state', () => {
    const {doc,url,state}=fixture();
    doc.querySelector('[id^="state-webCurrentSeller-"]')?.remove();
    state('webCurrentSeller',{
      sellerCell:{
        centerBlock:{title:{text:'Sample Retail'},titleIcon:{icon:'ic_m_multicolor_premium_plus'}},
        common:{action:{link:'/seller/sample-retail/'}},
      },
      rating:{title:{text:'4.9'}},
      header:{badge:{subscribed:{text:'166 K подписчиков'}}},
      trustFactors:[{title:{text:'Заказы'},badge:{text:'478 K'}}],
    });
    const p=parseOzonProduct(doc,url)!;
    expect(p.seller).toMatchObject({
      name:'Sample Retail',url:'https://www.ozon.ru/seller/sample-retail/',
      premium:true,subscribersCount:166000,ordersCount:478000,orders:'478 K',
    });
  });
  it('does not infer international shipping unless explicitly marked in shipping widget', () => {
    const {doc,url}=fixture();
    const d=doc.createElement('div'); d.setAttribute('data-widget','webDelivery');
    d.textContent='Ozon Global Доставка курьером С 15 декабря Бесплатно';
    doc.body.append(d);
    const p=parseOzonProduct(doc,url)!;
    expect(p.globalDelivery).toBe(true);
    expect(p.deliveries?.[0]).toMatchObject({global:true,free:true,method:'Доставка курьером'});
  });
  it('rejects non-product pages, lookalike domains and stale SPA state', () => {
    const {doc,url} = fixture();
    for (const u of ['https://www.ozon.ru/search/?text=x','https://www.ozon.ru/product/item-123/reviews/','https://ozon.ru.evil.test/product/123/','https://www.ozon.ru/product/123/']) expect(parseOzonProduct(doc,new URL(u))).toBeNull();
    expect(ozonSku(url)).toBe('5987907020');
  });
  it('keeps composition distinct from composition features; merges enrichment without duplicates', () => {
    const {doc,url,state} = fixture();
    const before = parseOzonProduct(doc,url)!;
    state('webDescription',{composition:'Aqua, glycerin'});
    const after = parseOzonProduct(doc,url)!;
    expect(after.composition).toBe('Aqua, glycerin');
    expect(mergeOzonProduct(after,before).composition).toBe(after.composition);
    expect(JSON.parse(formatOzonProducts([after],'json')).products[0].cardPrice).toBe(104245);
    expect(formatOzonProducts([after],'md')).toContain('С банками');
  });
  it('uses explicit visible payment labels if hydration removed widget state', () => {
    const {doc,url} = fixture();
    doc.querySelector('[id^="state-webPrice-"]')?.remove();
    const el = doc.createElement('div'); el.setAttribute('data-widget','webPrice');
    el.innerHTML = '<div><span class="tsHeadline600Large">104 245 ₽</span> <span>С банками</span></div><div><span class="tsHeadline500Medium">109 376 ₽</span> <span>С другими банками</span></div>';
    doc.body.append(el);
    const p = parseOzonProduct(doc,url)!;
    expect(p.cardPrice).toBe(104245); expect(p.cardPriceLabel).toBe('С банками'); expect(p.price).toBe(109376);
  });
  it('treats rich Ozon descriptions as inert text and excludes markup', () => {
    const {doc,url,state} = fixture();
    state('webDescription', {description:'<p>First <strong>bold</strong></p><script>window.injected = true</script><p>Second</p><iframe src="https://evil.example/"></iframe>'});
    const p = parseOzonProduct(doc,url)!;
    expect(p.description).toContain('First bold');
    expect(p.description).toContain('Second');
    expect(p.description).not.toContain('window.injected');
    expect(p.description).not.toContain('iframe');
  });
  it('does not infer card price from schema.org standard offer', () => {
    const {doc,url} = fixture();
    doc.querySelector('[id^="state-webPrice-"]')?.remove();
    const p = parseOzonProduct(doc,url)!;
    expect(p.cardPrice).toBeNull(); expect(p.price).toBe(109376);
  });
});

describe('Ozon public card enrichment',()=>{
  it('captures separate lazy composition, full characteristics, gallery and purchase-button delivery',()=>{
    const {doc,url,state}=fixture();
    state('webGallery',{sku:'5987907020',coverImage:'https://ir.ozone.ru/s3/multimedia-1-a/100.jpg?tracking=private',images:[
      {src:'https://ir.ozone.ru/s3/multimedia-1-a/100.jpg'},{src:'https://ir.ozone.ru/s3/multimedia-1-b/101.jpg'},{src:'https://evil.example/private.jpg'}]});
    state('webBrand',{content:{title:{text:[{type:'link',content:'Sample Brand'}]}}});
    state('paginator',{layoutContainer:'pdpPage2column',nextPage:url.pathname+'?layout_container=pdpPage2column&private=DO_NOT_EXPORT'});
    const partial=parseOzonProduct(doc,url)!;
    expect(partial.detailsStatus).toBe('deferred');
    expect(partial.composition).toBeNull();
    expect(partial.brand).toBe('Sample Brand');
    expect(partial.images).toEqual(['https://ir.ozone.ru/s3/multimedia-1-a/100.jpg','https://ir.ozone.ru/s3/multimedia-1-b/101.jpg']);
    const section=doc.createElement('section');
    section.innerHTML='<div data-widget="webDescription"><h2>Описание</h2><p>Полное описание товара</p></div><div data-widget="webDescription"><div><h3>Состав</h3><p>AQUA, GLYCERIN, ZINC PCA</p></div></div><div data-widget="webCharacteristics"><dl><dt>Особенности состава</dt><dd>Без спирта</dd></dl><dl><dt>Объем, мл</dt><dd>50</dd></dl></div><div data-widget="webAddToCart"><span>В корзину</span><span>Доставим завтра</span></div><div data-widget="webCoupon">Купон 10% при заказе от 500 ₽</div><div data-widget="profileLogo">PRIVATE_ACCOUNT</div>';
    doc.body.append(section);
    const full=parseOzonProduct(doc,url)!;
    expect(full.detailsStatus).toBe('observed');
    expect(full.composition).toBe('AQUA, GLYCERIN, ZINC PCA');
    expect(full.deliveries).toContainEqual(expect.objectContaining({etaText:'завтра',cost:null,method:null,locationDependent:true}));
    expect(full.couponTerms).toEqual(['Купон 10% при заказе от 500 ₽']);
    const merged=mergeOzonProduct(full,partial);
    expect(merged.composition).toBe(full.composition);
    expect(merged.detailsStatus).toBe('observed');
    const output=JSON.parse(formatOzonProducts([full],'json'));
    expect(output.products[0].images).toHaveLength(2);
    expect(output.products[0].missingFields).not.toContain('composition');
    expect(output.coverage.lowerSectionsObserved).toBe(1);
    expect(output.coverage.fields.composition).toEqual({filled:1,missing:0});
    expect(output.coverage.fields.images).toEqual({filled:1,missing:0});
    expect(output.coverage.fields.available).toEqual({filled:1,missing:0});
    expect(JSON.stringify(output)).not.toMatch(/DO_NOT_EXPORT|PRIVATE_ACCOUNT|evil\.example|tracking=private/);
    expect(formatOzonProducts([full],'md')).toContain('Условия купонов');
  });
  it('extracts labelled composition without guessing from composition features',()=>{
    const {doc,url,state}=fixture();
    state('webDescription',{description:'Sample. Состав: Aqua, Glycerin. Способ применения: ежедневно.'});
    expect(parseOzonProduct(doc,url)?.composition).toBe('Aqua, Glycerin');
    doc.querySelector('[id^="state-webDescription-"]')?.remove();
    state('webDescription',{description:'Особенности состава: без спирта.'});
    expect(parseOzonProduct(doc,url)?.composition).toBeNull();
  });
});

describe('Ozon source and quality diagnostics',()=>{
  it('does not use a contradictory schema identity or a promotion URL as a merchant profile',()=>{
    const {doc,url,state}=fixture();
    const ld=doc.querySelector('script[type="application/ld+json"]')!;
    const p=JSON.parse(ld.textContent!);p.sku='100001';ld.textContent=JSON.stringify(p);
    doc.querySelector('[id^="state-webProductMainWidget-"]')?.remove();
    expect(parseOzonProduct(doc,url)).toBeNull();
    state('webProductMainWidget',{sku:ozonSku(url)});
    state('webProductHeading',{title:'Example product'});
    doc.querySelector('[id^="state-webCurrentSeller-"]')?.remove();
    state('webCurrentSeller',{sellerCell:{centerBlock:{title:{text:'Example promotion'}},common:{action:{link:'/highlight/example/'}}}});
    const product=parseOzonProduct(doc,url)!;
    expect(product.seller).toBeNull();
    expect(product.sellerIdentityIssue).toBe('NON_SELLER_LINK');
    expect(product.description).toBeNull();
  });
  it('recognizes Ozon Express only in the current seller widget without inventing a numeric ID',()=>{
    const {doc,url,state}=fixture();
    doc.querySelector('[id^="state-webCurrentSeller-"]')?.remove();
    state('webCurrentSeller',{sellerCell:{centerBlock:{title:{text:'Ozon Express'}},common:{action:{link:'/highlight/express/?tracking=private'}}}});
    const p=parseOzonProduct(doc,url)!;
    expect(p.sellerIdentityIssue).toBeUndefined();
    expect(p.seller).toMatchObject({name:'Ozon Express',url:null,sellerId:null,sellerType:'platform_storefront',storefrontUrl:'https://www.ozon.ru/highlight/express/',identityEvidence:'current-seller-express'});
    const json=JSON.parse(formatOzonProducts([p,{...p,sku:'100002',seller:{...p.seller!}}],'json'));
    expect(json.sellers).toHaveLength(1);
    expect(json.sellers[0].identityBasis).toBe('platform_storefront');
    expect(json.products[0].sellerId).toBe(json.products[1].sellerId);
  });
  it('does not deduplicate unknown sellers by display name',()=>{
    const {doc,url}=fixture();
    const p=parseOzonProduct(doc,url)!;
    const next={...p,sku:'100002',seller:{...p.seller!}};
    const json=JSON.parse(formatOzonProducts([p,next],'json'));
    expect(json.sellers).toHaveLength(2);
    expect(json.products[0].sellerId).not.toBe(json.products[1].sellerId);
    expect(json.sellers.every((s:{identityBasis:string})=>s.identityBasis==='name_unverified')).toBe(true);
  });
  it('records uncertainty and potential conflicts without overwriting original product fields',()=>{
    const {doc,url}=fixture();const p=parseOzonProduct(doc,url)!;
    const one={...p,sku:'100001',title:'Example product 200 мл',reviewCount:12000,characteristics:[{name:'Объём, мл',values:['500']}],
      variants:[{sku:'100002',aspect:'Size',value:'Example',price:300,selected:false,available:null,priceBasis:'unknown' as const}]};
    const two={...p,sku:'100002',title:'Other product',reviewCount:12000,price:200,cardPrice:180};
    const data=JSON.parse(formatOzonProducts([one,two],'json'));
    expect(data.products[0].dataQuality.warnings).toContainEqual({code:'TITLE_VOLUME_DIFFERS',fields:['title','characteristics']});
    expect(data.products[0].dataQuality.measures.totalVolumeMl).toBeNull();
    expect(data.products[0].characteristics).toEqual(one.characteristics);
    expect(data.products[0].reviewCountScope).toBe('unknown');
    expect(data.consistency.possibleSharedReviewCounters).toEqual([{count:12000,skus:['100001','100002'],scope:'unknown'}]);
    expect(data.consistency.unresolvedVariantPriceDifferences[0]).toMatchObject({parentSku:'100001',variantSku:'100002',basis:'unknown'});
    expect(data.coverage.fields.alternativeOffersCount.missing).toBe(2);
    expect(data.products[0].missingFields).toContain('alternativeOffersCount');
    expect(data.qualityCoverage.fields.composition.unknown).toBe(2);
  });
});

it('preserves actual field evidence when an older full description survives a brief re-read',()=>{
  const {doc,url,state}=fixture();
  const t1=new Date('2025-01-01T10:00:00Z'),t2=new Date('2025-01-01T11:00:00Z');
  state('webDescription',{description:'Full description',composition:'Water, Glycerin'});
  const old=parseOzonProduct(doc,url,t1)!;
  doc.querySelector('[id^="state-webDescription-"]')?.remove();
  state('webDescription',{description:'Full'});
  const next=parseOzonProduct(doc,url,t2)!;
  const merged=mergeOzonProduct(old,next);
  expect(merged.description).toBe('Full description');
  expect(merged.fieldEvidence?.description).toEqual({source:'state:description',observedAt:t1.toISOString()});
  expect(merged.fieldEvidence?.composition).toEqual({source:'state:composition',observedAt:t1.toISOString()});
  expect(merged.fieldEvidence?.price).toEqual({source:'state:webPrice',observedAt:t2.toISOString()});
});

it('reads ordered ingredient arrays and full INCI labels without inventing concentrations',()=>{
  const {doc,url,state}=fixture();
  state('webDescription',{ingredients:['Aqua','Glycerin','Panthenol']});
  expect(parseOzonProduct(doc,url)?.composition).toBe('Aqua, Glycerin, Panthenol');
  doc.querySelector('[id^="state-webDescription-"]')?.remove();
  const section=doc.createElement('section');section.setAttribute('data-widget','webFullCharacteristics');
  section.innerHTML='<dl><dt>Полный состав (INCI)</dt><dd>Aqua, Glycerin, Panthenol</dd></dl>';doc.body.append(section);
  expect(parseOzonProduct(doc,url)?.composition).toBe('Aqua, Glycerin, Panthenol');
  section.innerHTML='<button>Показать полностью</button>';
  expect(parseOzonProduct(doc,url)?.detailsStatus).toBe('deferred');
});

it('writes an equivalent normalized Ozon JSON file without losing seller references',async()=>{
  const {doc,url}=fixture();
  const p=parseOzonProduct(doc,url)!;
  const rows=[p,{...p,sku:'100001',title:'Second product',seller:{...p.seller!}}];
  const file=await formatOzonProductsFile(rows,'json');
  if(typeof file==='string')throw Error('Expected Blob');
  const actual=JSON.parse(await file.text()),expected=JSON.parse(formatOzonProducts(rows,'json'));
  expect({...actual,exportedAt:null}).toEqual({...expected,exportedAt:null});
});
