import { expect,it } from 'vitest';
import { DOMParser } from 'linkedom/worker';
import { captureWb,parseWbProduct,parseWbSeller,parseWbListing,wbKind,wbCatalog,wbPageKey,wbProductUrl,wbFullDetails,mergeWbProducts,formatWb,formatWbFile } from './wildberries';
const doc=(html:string)=>new DOMParser().parseFromString('<html><body>'+html+'</body></html>','text/html') as unknown as Document;
const phone='2066921922',cream='178846096';
const product=(id:string,wallet=false)=>'<div class="product-page" data-testid="'+id+'"><a data-testid="product-line-name" href="'+wbProductUrl(id)+'">Sample</a><h2 class="productTitle--fixture">Sample product</h2><a data-testid="product-brand-link" href="/brands/sample">Sample</a><span data-testid="product-price-final">'+(wallet?'793':'49 969')+' ₽</span>'+(wallet?'<button data-testid="product-price-wallet">769 ₽</button>':'<button class="priceBlockCustomCharges--fixture">Пошлина + 5 486 ₽</button>')+'<span class="priceBlockOldPrice--fixture">'+(wallet?'2 511':'85 741')+' ₽</span><a data-testid="product-header-reviews" href="/catalog/'+id+'/feedbacks?size=3636441080">'+(wallet?'4,9 · 1 255 оценок':'5 · 10 оценок')+'</a><a data-testid="product-header-questions">79 вопросов</a><div data-testid="product-characteristics-short"><table><tr data-characteristic="Вес с упаковкой, г" data-testid="product-characteristic-row"><th>Вес с упаковкой, г</th><td>750</td></tr></table></div><button data-testid="product-characteristics-button">Характеристики и описание</button><div class="deliveryInfoWrap--fixture"><div class="deliveryTitleWrapper--fixture">'+(wallet?'Послезавтра':'17–21 декабря')+' ,</div> склад '+(wallet?'WB':'продавца')+'</div><a data-testid="product-seller-link" href="/seller/236845"><span class="sellerInfoNameDefaultText--fixture">Sample Store</span><span class="sellerInfoRatingText--fixture">4,9</span></a><span data-testid="cardId">'+id+'</span></div>';
const tile=(id:string)=>'<article class="product-card" data-nm-id="'+id+'"><a data-testid="product-card-link" href="'+wbProductUrl(id)+'"></a><span data-testid="productName">Sample '+id+'</span><span data-testid="productBrand">Sample</span><div data-testid="product-card-price"><ins data-testid="product-card-current-price">49 969 ₽</ins><del>85 741 ₽</del></div><span data-testid="catalogCardRating">5</span><span data-testid="catalogCardCommentCount">· 10 оценок</span><a data-testid="order-button">11 декабря</a></article>';
const grid=(body:string)=>'<div class="catalog-page__content"><div class="product-card-list">'+body+'</div></div>';
it('recognizes product, search, category, seller and brand routes, excludes account/reviews and tracking',()=>{
  expect(wbKind(wbProductUrl(phone))).toBe('product');
  expect(wbCatalog('https://www.wildberries.ru/catalog/0/search.aspx?search=phone')).toBe('search');
  expect(wbCatalog('https://www.wildberries.ru/catalog/elektronika/smartfony-i-telefony/vse-smartfony')).toBe('category');
  expect(wbCatalog('https://www.wildberries.ru/seller/236845')).toBe('store');
  expect(wbCatalog('https://www.wildberries.ru/brands/nubia/smartfony')).toBe('brand');
  expect(wbPageKey('https://www.wildberries.ru/seller/236845?page=2&token=PRIVATE')).toBe('https://www.wildberries.ru/seller/236845?page=2');
  for(const u of ['https://www.wildberries.ru/lk/basket','https://www.wildberries.ru/catalog/2066921922/feedbacks','https://wildberries.ru.evil.test/seller/123','http://www.wildberries.ru/seller/123'])expect(wbKind(u)).toBeNull();
});
it('keeps marketplace duty, ordinary price and wallet separate; scopes to requested article',()=>{
  const d=doc(grid(tile(cream))+product(phone));
  const p=parseWbProduct(d,new URL(wbProductUrl(phone)))!;
  expect(p).toMatchObject({id:phone,price:49969,originalPrice:85741,walletPrice:null,customsPayment:5486,rating:5,ratingsCount:10,delivery:'17–21 декабря',warehouse:'склад продавца',sellerId:'236845',description:null,detailsLevel:'summary',variantId:'3636441080'});
  expect(p.characteristics).toEqual([{name:'Вес с упаковкой, г',values:['750']}]);
  expect(captureWb(d,new URL(wbProductUrl(phone)))?.products).toHaveLength(1);
  expect(parseWbProduct(d,new URL(wbProductUrl(cream)))).toBeNull();
  const c=parseWbProduct(doc(product(cream,true)),new URL(wbProductUrl(cream)))!;
  expect(c).toMatchObject({price:793,walletPrice:769,originalPrice:2511,customsPayment:null,rating:4.9,ratingsCount:1255,questionsCount:79,warehouse:'склад WB'});
  expect(JSON.parse(formatWb([p,c],[],'json')).products).toHaveLength(2);
  expect(formatWb([p,c],[],'md')).toContain('Пошлина площадки, ₽: 5486');
});
it('adds expanded named details without copying unrelated dialog or customer text',()=>{
  const d=doc(product(phone)+'<div role="dialog"><h2>Характеристики и описание</h2><table><tr><th>Модель</th><td>Z80 Ultra</td></tr></table><h3>Описание</h3><p>Fixture description of product</p></div><div role="dialog"><h2>Отзывы</h2><p>PRIVATE REVIEW</p></div>');
  const p=parseWbProduct(d,new URL(wbProductUrl(phone)))!;
  expect(p).toMatchObject({description:'Fixture description of product',detailsLevel:'expanded'});
  expect(p.characteristics).toContainEqual({name:'Модель',values:['Z80 Ultra']});
  expect(JSON.stringify(p)).not.toContain('PRIVATE REVIEW');
});
it('captures only primary grid and deduplicates all four catalog kinds; upgrades to product',()=>{
  const ids=Array.from({length:40},(_,i)=>String(500000000+i));
  const d=doc(grid(ids.map(tile).join('')+tile(ids[0]!))+'<aside>'+tile('999999999')+'</aside>');
  for(const path of ['/brands/nubia','/seller/236845','/catalog/0/search.aspx?search=phone','/catalog/elektronika/smartfony']){
    const ps=parseWbListing(d,new URL('https://www.wildberries.ru'+path));
    expect(ps.map(p=>p.id)).toEqual(ids);expect(ps[0]).toMatchObject({source:'listing',listingPrice:49969,price:null,walletPrice:null});
  }
  const preview=parseWbListing(doc(grid(tile(phone))),new URL('https://www.wildberries.ru/brands/nubia'));
  const full=parseWbProduct(doc(product(phone)),new URL(wbProductUrl(phone)))!;
  expect(mergeWbProducts(preview,[full])).toEqual([{...full,listingPrice:49969}]);
  expect(mergeWbProducts([full],preview)).toEqual([full]);
});
it('extracts store metrics without treating a recommendation as a seller item',()=>{
  const d=doc('<div class="catalog-page--seller"><div class="catalog-page__seller-details"><h2>Sample Store</h2><div class="linkRow--x"><span class="linkRating--x">4,9</span><span class="linkFeedbacks--x">826 034 оценки</span> Премиум‑продавец</div><div class="badge--x"><b class="badgeValue--x">5 893 816</b><span class="badgeName--x">товаров продано</span></div><div class="badge--x"><b class="badgeValue--x">92%</b><span class="badgeName--x">заказов выкуплено</span></div><div class="badge--x"><b class="badgeValue--x">5 лет 6 мес</b><span class="badgeName--x">на Wildberries</span></div></div>'+grid(tile(cream))+'</div>');
  const u=new URL('https://www.wildberries.ru/seller/236845');
  expect(parseWbSeller(d,u)).toMatchObject({id:'236845',rating:4.9,ratingsCount:826034,soldCount:5893816,buyoutPercent:92,tenure:'5 лет 6 мес',premium:true,source:'store'});
  expect(captureWb(d,u)?.products[0]?.sellerId).toBe('236845');
});

it('does not equate expanded characteristics without a hydrated description with a full card',()=>{
  const shell=product(phone)+'<div role="dialog"><h2>Характеристики и описание</h2><table><tr><th>Модель</th><td>Fixture</td></tr></table></div>';
  const p=parseWbProduct(doc(shell),new URL(wbProductUrl(phone)))!;
  expect(p.detailsLevel).toBe('expanded');expect(wbFullDetails(p)).toBe(false);
  const full=doc(shell.slice(0,-6)+'<h3>Описание</h3><p>Delayed description of product</p></div>');
  expect(wbFullDetails(parseWbProduct(full,new URL(wbProductUrl(phone)))!)).toBe(true);
});

it('retains pharmacy-route identities in the primary grid',()=>{
  const id='500000001',u=new URL('https://www.wildberries.ru/eapteka/catalog/'+id+'/detail.aspx');
  expect(wbKind(u)).toBe('product');
  expect(wbPageKey(u)).toBe(wbProductUrl(id));
  const d=doc(grid(tile(id).replace(wbProductUrl(id),u.href)));
  const rows=parseWbListing(d,new URL('https://www.wildberries.ru/catalog/0/search.aspx?search=sample'));
  expect(rows.map(p=>p.id)).toEqual([id]);
  expect(rows[0]?.listingPrice).toBe(49969);
  expect(rows[0]?.price).toBeNull();
});
it('excludes nested recommendation carousels even when they have unique SKUs',()=>{
  const primary='500000001',recommended='500000002',other='500000003';
  const d=doc(grid(tile(primary)+'<section class="commonCarousel j-home-sale-carousel"><h2>Похожие товары</h2>'+tile(primary)+tile(recommended)+'</section>'+tile(other)));
  expect(parseWbListing(d,new URL('https://www.wildberries.ru/catalog/0/search.aspx?search=sample')).map(p=>p.id)).toEqual([primary,other]);
});

it('writes an equivalent Wildberries JSON file including price basis and details',async()=>{
  const p=parseWbProduct(doc(product(phone)),new URL(wbProductUrl(phone)))!;
  const c=parseWbProduct(doc(product(cream,true)),new URL(wbProductUrl(cream)))!;
  const file=await formatWbFile([p,c],[],'json');
  if(typeof file==='string')throw Error('Expected Blob');
  const actual=JSON.parse(await file.text()),expected=JSON.parse(formatWb([p,c],[],'json'));
  expect({...actual,exportedAt:null}).toEqual({...expected,exportedAt:null});
});
