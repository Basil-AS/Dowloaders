import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { extractDelivery, extractOzonVerifiedBrands, metricCount, parseOzonSellerPage } from './ozon-details';
import { formatOzonProducts, type OzonProduct } from './ozon';

function doc(): Document {
  return new Window().document as unknown as Document;
}
function shopFixture(): { page:Document; url:URL } {
  const page = doc();
  const state = page.createElement('div');
  state.id = 'state-sellerTransparency-123-default-1';
  state.setAttribute('data-state',JSON.stringify({
    title:{text:'Sample Retail'},
    badges:[
      {leftIcon:'ic_m_multicolor_premium_plus'},
      {leftIcon:'ic_m_star_filled',text:'4,9'},
      {leftIcon:'ic_m_speech_bubble_filled',text:'193 K отзывов'},
      {leftIcon:'ic_m_box_filled',text:'477 K заказов'},
    ],
    buttons:[{type:'favoriteButton',favoriteButton:{id:1234567}}],
  }));
  page.body.append(state);
  const info = page.createElement('section');
  // Ozon renders these as distinct leaf spans: textContent of their
  // parent would merge labels with values without whitespace.
  info.innerHTML = '<div><span>Premium магазин</span>' +
    '<span>Это крупный магазин, который прошёл специальную проверку.</span>' +
    '<span>Покупатели высоко оценивают качество товаров</span></div>' +
    '<div><span>Заказов</span><span>477 K</span></div>' +
    '<div><span>Работает с Ozon</span><span>2 года</span></div>' +
    '<div><span>Средняя оценка товаров</span><span>4,9 из 5</span></div>' +
    '<div><span>Количество отзывов</span><span>193 K</span></div>';
  page.body.append(info);
  return {page,url:new URL('https://www.ozon.ru/seller/sample-retail/?session=PRIVATE_TOKEN')};
}

describe('Ozon store profiles from public merchant HTML',()=>{
  it('reads shop name, verified Premium, sales, tenure and reputation',()=>{
    const {page,url}=shopFixture();
    const shop=parseOzonSellerPage(page,url);
    expect(shop).toMatchObject({
      name:'Sample Retail',url:'https://www.ozon.ru/seller/sample-retail/',
      sellerId:'1234567',premium:true,rating:4.9,ordersCount:477000,
      tenure:'2 года',reviewCount:193000,productAverageRating:4.9,
    });
    expect(shop?.premiumDescription).toContain('прошёл специальную проверку');
    expect(JSON.stringify(shop)).not.toContain('PRIVATE_TOKEN');
  });
  it('reads only the verified-brands cellList immediately following the named heading',()=>{
    const {page,url}=shopFixture();
    const header=page.createElement('div');
    header.setAttribute('data-widget','textWidget');
    header.textContent='Проверенные бренды магазина';
    const separator=page.createElement('div');
    separator.setAttribute('data-widget','separator');
    const brands=page.createElement('div');
    brands.setAttribute('data-widget','cellList');
    brands.innerHTML=[
      '<div><span>Sample Retail</span></div>',
      '<div><span>Apple</span></div>',
      '<div><span>Valve</span></div>',
      '<div><span>HyperX</span></div>',
      '<div><span>Apple</span></div>',
      '<div><span>DJI</span></div>',
    ].join('');
    const legal=page.createElement('div');
    legal.setAttribute('data-widget','textBlock');
    legal.textContent='PRIVATE_ADDRESS_SENTINEL';
    page.body.append(header,separator,brands,legal);
    expect(extractOzonVerifiedBrands(page)).toEqual(['Sample Retail','Apple','Valve','HyperX','DJI']);
    const seller=parseOzonSellerPage(page,url)!;
    expect(seller.verifiedBrands).toEqual(['Sample Retail','Apple','Valve','HyperX','DJI']);
    const exported=JSON.parse(formatOzonProducts([],'json',[seller]));
    expect(exported.sellers[0].verifiedBrands).toEqual(['Sample Retail','Apple','Valve','HyperX','DJI']);
    expect(JSON.stringify(exported)).not.toContain('PRIVATE_ADDRESS_SENTINEL');
    expect(formatOzonProducts([],'md',[seller])).toContain('Проверенные бренды магазина:');
  });
  it('does not treat unrelated brand grids as a verified store section',()=>{
    const {page,url}=shopFixture();
    const carousel=page.createElement('div');
    carousel.setAttribute('data-widget','cellList');
    carousel.innerHTML='<span>Unrelated brand</span>';
    page.body.append(carousel);
    expect(extractOzonVerifiedBrands(page)).toBeNull();
    expect(parseOzonSellerPage(page,url)?.verifiedBrands).toBeNull();
  });
  it('rejects non-shop and off-domain pages',()=>{
    const {page}=shopFixture();
    expect(parseOzonSellerPage(page,new URL('https://www.ozon.ru/category/phones/'))).toBeNull();
    expect(parseOzonSellerPage(page,new URL('https://ozon.ru.evil.test/seller/sample-retail/'))).toBeNull();
  });
  it('keeps normalized seller-only exports and joins products by canonical shop URL',()=>{
    const {page,url}=shopFixture();
    const shop=parseOzonSellerPage(page,url)!;
    const product:OzonProduct={
      sku:'123456789',title:'Example product',url:'https://www.ozon.ru/product/sample-123456789/',
      capturedAt:'2026-12-07T00:00:00.000Z',currency:'RUB',cardPrice:990,cardPriceLabel:'С банками',
      price:1100,originalPrice:1500,available:true,rating:4.8,reviewCount:321,
      brand:'Example',description:'Example description',composition:null,
      characteristics:[{name:'Material',values:['Steel']}],
      seller:{name:'Sample Retail',url:shop.url,rating:4.8,orders:'478 K',tenure:null},
    };
    const exportData=JSON.parse(formatOzonProducts([product],'json',[shop]));
    expect(exportData.schemaVersion).toBe(2);
    expect(exportData.sellers).toHaveLength(1);
    expect(exportData.sellers[0]).toMatchObject({ordersCount:477000,tenure:'2 года',reviewCount:193000});
    expect(exportData.products[0].sellerId).toBe(exportData.sellers[0].id);
    expect(exportData.products[0].seller).toBeUndefined();
    const onlyShop=JSON.parse(formatOzonProducts([],'json',[shop]));
    expect(onlyShop.products).toEqual([]);
    expect(onlyShop.sellers).toHaveLength(1);
  });
  it('parses compact metric units and does not invent quantities',()=>{
    expect(metricCount('337 K')).toBe(337000);
    expect(metricCount('138 K')).toBe(138000);
    expect(metricCount('193 тыс.')).toBe(193000);
    expect(metricCount('no data')).toBeNull();
  });
});

describe('Ozon delivery cards from rendered product HTML',()=>{
  it('preserves both delivery methods, estimates and included cost without private location',()=>{
    const page=doc();
    const grid=page.createElement('div');
    grid.setAttribute('data-widget','webPdpGrid');
    grid.innerHTML = '<div><span>Курьерской службой партнёра</span><span>С 10 декабря</span>' +
      '<span>Входит в заказ</span></div>' +
      '<div><span>Пункты выдачи Ozon</span><span>С 10 декабря</span><span>Входит в заказ</span></div>' +
      '<button>Условия доставки из-за рубежа</button>' +
      '<div>PRIVATE_ADDRESS_SENTINEL</div>';
    page.body.append(grid);
    const parsed=extractDelivery(page);
    expect(parsed).toHaveLength(2);
    expect(parsed).toEqual(expect.arrayContaining([
      expect.objectContaining({method:'Курьерской службой партнёра',etaText:'С 10 декабря',costText:'Входит в заказ',includedInOrder:true,global:true}),
      expect.objectContaining({method:'Пункты выдачи Ozon',etaText:'С 10 декабря',costText:'Входит в заказ',includedInOrder:true,global:true}),
    ]));
    expect(JSON.stringify(parsed)).not.toContain('PRIVATE_ADDRESS_SENTINEL');
  });
  it('returns no delivery promise when no recognized method/date/price exists',()=>{
    const page=doc();
    const grid=page.createElement('div');
    grid.setAttribute('data-widget','webPdpGrid');
    grid.textContent='Delivery information not yet loaded';
    page.body.append(grid);
    expect(extractDelivery(page)).toEqual([]);
  });
});
