import {buildJsonCollectionBlob,formatJsonCollection} from './json-collection';
import { productPricing,type CustomsRate } from './customs';
import { pricingText } from './price-total';
import {WB_FIELDS,withCommerceQuality,compositionFromRecord} from './commerce-quality';
/** Wildberries public page adapter. Never read header geography, account,
 * checkout, customer names, tokens or opaque catalog payloads. */
export const WB_ORIGINS=['https://www.wildberries.ru/*','https://wildberries.ru/*'];
export type WbKind='product'|'store'|'listing';
export type WbCatalog='search'|'category'|'brand'|'store';
const clean=(s:string|null|undefined)=>s?.replace(/[\u00a0\u202f\u2009]/g,' ').replace(/\s+/g,' ').trim().slice(0,20000)||null;
const text=(el:Element|Document|null|undefined,selector?:string)=>clean((selector?el?.querySelector(selector):el)?.textContent);
const test=(name:string)=>'[data-testid="'+name+'"]';
const part=(prefix:string)=>'[class*="'+prefix+'--"]';
const uniq=(values:(string|null|undefined)[])=>[...new Set(values.filter((x):x is string=>!!x))];
const num=(s:string|null|undefined)=>{
  const v=clean(s)?.match(/^\s*(\d+(?:[ ,.]?\d+)*)/);
  if(!v)return null;
  const n=Number(v[1]!.replace(/ /g,'').replace(',','.'));
  return Number.isFinite(n)&&n>=0?n:null;
};
const count=(s:string|null|undefined)=>{
  const m=clean(s)?.match(/(\d[\d ]*)(?=\s*(?:оцен|отзыв|вопрос|товар|заказ))/i);
  if(!m)return null;
  const n=Number(m[1]!.replace(/ /g,''));
  return Number.isSafeInteger(n)&&n>=0?n:null;
};
const rating=(s:string|null|undefined)=>{const n=num(s);return n!=null&&n<=5?n:null;};
const money=(s:string|null|undefined)=>{
  const m=clean(s)?.match(/(\d[\d ]*(?:[.,]\d{1,2})?)\s*₽/);
  if(!m)return null;
  const n=Number(m[1]!.replace(/ /g,'').replace(',','.'));
  return Number.isFinite(n)&&n>=0?n:null;
};
function safeUrl(input:string|URL|undefined|null):URL|null{
  try{const u=new URL(String(input));return u.protocol==='https:'&&['www.wildberries.ru','wildberries.ru'].includes(u.hostname)&&!u.username&&!u.password&&!u.port?u:null;}catch{return null;}
}
export function wbProductId(input:string|URL|undefined|null){return safeUrl(input)?.pathname.match(/^\/(?:eapteka\/)?catalog\/(\d{3,15})\/detail\.aspx\/?$/)?.[1]??null;}
export function wbStoreId(input:string|URL|undefined|null){return safeUrl(input)?.pathname.match(/^\/seller\/(\d{3,15})\/?$/)?.[1]??null;}
export function wbCatalog(input:string|URL|undefined|null):WbCatalog|null{
  const u=safeUrl(input);if(!u)return null;
  if(wbStoreId(u))return 'store';
  if(/^\/catalog\/0\/search\.aspx\/?$/.test(u.pathname))return 'search';
  if(/^\/brands\/[\w%-]+(?:\/[\w%-]+)*\/?$/.test(u.pathname))return 'brand';
  if(/^\/catalog\/[a-z][\w%-]*(?:\/[\w%-]+)*\/?$/i.test(u.pathname)&&!/^\/catalog\/(?:0|[0-9]+)(?:\/|$)/.test(u.pathname))return 'category';
  return null;
}
export function wbKind(input:string|URL|undefined|null):WbKind|null{
  return wbProductId(input)?'product':wbStoreId(input)?'store':wbCatalog(input)?'listing':null;
}
export const wbProductUrl=(id:string)=>'https://www.wildberries.ru/catalog/'+id+'/detail.aspx';
export const wbStoreUrl=(id:string)=>'https://www.wildberries.ru/seller/'+id;
export function wbPageKey(input:string|URL|undefined|null):string|null{
  const u=safeUrl(input),kind=wbKind(u);if(!u||!kind)return null;
  if(kind==='product')return wbProductUrl(wbProductId(u)!);
  const out=new URL('https://www.wildberries.ru'+u.pathname.replace(/\/$/,''));
  // transient route identity only. Do not persist search query or filters.
  for(const [k,v] of [...u.searchParams].sort(([a],[b])=>a.localeCompare(b)))
    if(/^(?:search|page|sort|brand|supplier|subject|priceU|fbrand|fsupplier|f\d+|xsubject|foriginal|discount|xpromo)$/i.test(k)&&v.length<=300)out.searchParams.append(k,v);
  return out.href;
}
const href=(el:Element|null,u:URL)=>{try{return new URL(el?.getAttribute('href')??'',u).href;}catch{return '';}};
const image=(raw:string|null|undefined,id:string)=>{
  try{const u=new URL(raw??'');
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
      /(?:^|\.)(?:wbbasket\.ru|geobasket\.ru|wb\.ru)$/i.test(u.hostname)&&
      u.pathname.includes('/'+id+'/images/')?u.origin+u.pathname:null;
  }catch{return null;}
};
export interface WbCharacteristic{name:string;values:string[]}
export interface WbSeller {
  id:string;url:string;name:string;rating:number|null;ratingsCount:number|null;soldCount:number|null;
  buyoutPercent:number|null;tenure:string|null;premium:boolean|null;source:'card'|'store';
}
export interface WbProduct {
  market:'Wildberries';id:string;url:string;title:string;brand:string|null;source:'listing'|'product';
  price:number|null;listingPrice:number|null;listingPriceBasis?:'minimum'|'displayed';listingPriceLabel?:string|null;walletPrice:number|null;originalPrice:number|null;currency:'RUB'|null;
  discountPercent:number|null;customsPayment:number|null;customsApproximate:boolean|null;
  sellerId:string|null;sellerName:string|null;sellerRating:number|null;
  rating:number|null;ratingsCount:number|null;questionsCount:number|null;
  delivery:string|null;warehouse:string|null;returnPolicy:string|null;description:string|null;
  available?:boolean|null;deliveryCostRub?:number|null;deliveryCostLabel?:string|null;promotionDeadline?:string|null;metadataSource?:'panel'|'cdn';
  characteristics:WbCharacteristic[];detailsLevel:'listing'|'summary'|'expanded';
  categories:{name:string;url:string}[];brandUrl:string|null;imageUrls:string[];
  promotions:string[];originalBadge:boolean|null;selectedOption:string|null;variantId:string|null;
  variants:{id:string;url:string;label:string|null}[];
  observedAt:string;
}
export interface WbCapture {kind:WbKind;pageKey:string;catalog:WbCatalog|null;products:WbProduct[];sellers:WbSeller[]}
const discount=(price:number|null,original:number|null)=>price!=null&&original!=null&&original>price?Math.round((1-price/original)*100):null;
function blank(id:string,title:string,source:WbProduct['source']):WbProduct{
  return {market:'Wildberries',id,url:wbProductUrl(id),title,source,brand:null,price:null,listingPrice:null,walletPrice:null,originalPrice:null,currency:null,
    discountPercent:null,customsPayment:null,customsApproximate:null,sellerId:null,sellerName:null,sellerRating:null,rating:null,ratingsCount:null,questionsCount:null,
    delivery:null,warehouse:null,returnPolicy:null,description:null,characteristics:[],detailsLevel:source==='product'?'summary':'listing',
    categories:[],brandUrl:null,imageUrls:[],promotions:[],originalBadge:null,selectedOption:null,variantId:null,variants:[],observedAt:new Date().toISOString()};
}
const categoryLinks=(root:Element,u:URL)=>{
  const out:{name:string;url:string}[]=[];
  for(const a of root.querySelectorAll('a[href]')){
    const name=text(a),url=href(a,u);
    if(name&&wbCatalog(url)==='category'&&!out.some(x=>x.url===url))out.push({name,url:new URL(url).origin+new URL(url).pathname});
  }
  return out;
};
function characteristics(root:Element):WbCharacteristic[]{
  const out:WbCharacteristic[]=[];
  for(const row of root.querySelectorAll('[data-characteristic], tr')){
    const name=clean(row.getAttribute('data-characteristic'))??text(row,'th');
    const value=text(row,'td');
    if(!name||!value||/^(?:артикул|sku)$/i.test(name))continue;
    const existing=out.find(x=>x.name===name);
    if(existing){if(!existing.values.includes(value))existing.values.push(value);}
    else out.push({name,values:[value]});
    if(out.length>=300)break;
  }
  return out;
}
/** Only the product's named details panel; never capture the surrounding page,
 * customer reviews or generic document description. Supports tables and dl. */
/** A price or a partially hydrated details panel is not a full card. */
export function wbFullDetails(p:WbProduct|undefined):boolean{
  return !!p&&p.source==='product'&&p.detailsLevel==='expanded'&&!!p.description?.trim()&&p.characteristics.length>0;
}
export function wbDetailsPanel(doc:Document,root:Element):Element|null{
  const heading='Характеристики и описание';
  const candidates=[...doc.querySelectorAll('[role="dialog"], [class*="drawer--"], [class*="Drawer--"], [class*="modal--"], [class*="Modal--"], [class*="popup--"], [class*="Popup--"]')];
  return candidates.find(panel=>!panel.contains(root)&&!panel.closest('[hidden],[aria-hidden="true"]')&&!panel.classList.contains('vjs-hidden')&&
    [...panel.querySelectorAll('h1,h2,h3,[role="heading"],[class*="title--"],[class*="Title--"]')].some(x=>text(x)===heading))??null;
}
export function wbExpandedDetails(doc:Document,root:Element){
  const button=root.querySelector(test('product-characteristics-button'));
  if(!button)return null;
  const panel=wbDetailsPanel(doc,root);
  if(panel){
    const specs=characteristics(panel);
    for(const dt of panel.querySelectorAll('dt')){
      const name=text(dt),dd=dt.nextElementSibling,value=dd?.tagName.toLowerCase()==='dd'?text(dd):null;
      if(name&&value&&!specs.some(x=>x.name===name))specs.push({name,values:[value]});
    }
    let description:string|null=null;
    for(const h of panel.querySelectorAll('h1,h2,h3,h4,[role="heading"],[class*="title--"],[class*="Title--"]')){
      if(text(h)!=='Описание')continue;
      const next=h.nextElementSibling;
      const value=text(next);
      if(value&&value!=='Характеристики'&&value.length>8){description=value;break;}
      const p=h.parentElement;
      if(p){const paras=uniq([...p.querySelectorAll('p')].map(x=>text(x)));if(paras.length)description=paras.join('\n');}
    }
    if(specs.length||description)return {characteristics:specs,description};
  }
  return null;
}
export function wbSellerFromProduct(root:Element,u:URL):WbSeller|null{
  const a=root.querySelector(test('product-seller-link')),id=wbStoreId(href(a,u));
  const name=text(a,part('sellerInfoNameDefaultText'));
  if(!id||!name)return null;
  return {id,url:wbStoreUrl(id),name,rating:rating(text(a,part('sellerInfoRatingText'))),ratingsCount:null,soldCount:null,buyoutPercent:null,tenure:null,
    premium:a?.querySelector('[class*="premium--"]')?true:null,source:'card'};
}
export function parseWbSeller(doc:Document,u:URL):WbSeller|null{
  const id=wbStoreId(u),root=doc.querySelector('.catalog-page--seller .catalog-page__seller-details');
  if(!id||!root)return null;
  const canonical=doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
  if(canonical&&wbStoreId(canonical)!==id)return null;
  const name=text(root,'h2')??text(root,part('title'));
  if(!name)return null;
  const metrics=[...root.querySelectorAll(part('badge'))].map(x=>[text(x,part('badgeName')),text(x,part('badgeValue'))]);
  const metric=(re:RegExp)=>metrics.find(([k])=>k&&re.test(k))?.[1]??null;
  const sold=num(metric(/товаров продано/i));
  const buyout=num(metric(/заказов выкуплено/i));
  return {id,url:wbStoreUrl(id),name,rating:rating(text(root,part('linkRating'))??text(root,part('linkLeft'))),
    ratingsCount:count(text(root,part('linkFeedbacks'))),soldCount:sold,buyoutPercent:buyout!=null&&buyout<=100?buyout:null,
    tenure:metric(/на Wildberries/i),premium:text(root)?.includes('Премиум')?true:null,source:'store'};
}
export function parseWbProduct(doc:Document,u:URL):WbProduct|null{
  const id=wbProductId(u);if(!id)return null;
  const root=[...doc.querySelectorAll('.product-page')].find(x=>x.getAttribute('data-testid')===id);
  if(!root)return null;
  const actual=text(root,test('cardId'));
  if(actual&&actual!==id)return null;
  const line=root.querySelector(test('product-line-name'));
  if(line&&wbProductId(href(line,u))!==id)return null;
  const title=text(root,part('productTitle'))??text(line);
  if(!title)return null;
  const p=blank(id,title,'product');
  const seller=wbSellerFromProduct(root,u);
  const brand=root.querySelector(test('product-brand-link'));
  const current=text(root,test('product-price-final')),wallet=text(root,test('product-price-wallet')),old=text(root,part('priceBlockOldPrice'));
  p.brand=text(brand);p.brandUrl=wbCatalog(href(brand,u))==='brand'?new URL(href(brand,u)).origin+new URL(href(brand,u)).pathname:null;
  p.price=money(current);p.walletPrice=money(wallet);p.originalPrice=money(old);
  p.currency=[p.price,p.walletPrice,p.originalPrice].some(n=>n!=null)?'RUB':null;
  p.discountPercent=discount(p.price,p.originalPrice);
  const charge=text(root,part('priceBlockCustomCharges'));
  p.customsPayment=charge&&/пошлин/i.test(charge)?money(charge):null;
  p.customsApproximate=p.customsPayment!=null?true:null;
  const review=text(root,test('product-header-reviews'))??text(root,test('product-line-rating'));
  p.rating=rating(review);p.ratingsCount=count(review);p.questionsCount=count(text(root,test('product-header-questions')));
  p.delivery=text(root,part('deliveryTitleWrapper'))?.replace(/\s*,\s*$/,'')??null;
  const delivery=text(root,part('deliveryInfoWrap'));
  p.warehouse=delivery?.match(/склад (?:WB|продавца|Wildberries)/i)?.[0]??null;
  p.sellerId=seller?.id??null;p.sellerName=seller?.name??null;p.sellerRating=seller?.rating??null;
  const short=root.querySelector(test('product-characteristics-short'));
  p.characteristics=short?characteristics(short):characteristics(root.querySelector(test('product-characteristic-row'))?.parentElement??root);
  const expanded=wbExpandedDetails(doc,root);
  if(expanded){
    const map=new Map(p.characteristics.map(x=>[x.name,x]));
    for(const c of expanded.characteristics)map.set(c.name,c);
    p.characteristics=[...map.values()];p.description=expanded.description;
    if(expanded.description||expanded.characteristics.length>0){p.detailsLevel='expanded';p.metadataSource='panel';}
  }
  const bread=root.querySelector(part('breadcrumbsContainer'));
  p.categories=bread?categoryLinks(bread,u):[];
  p.originalBadge=text(root,part('originalMark'))==='Оригинал'?true:null;
  p.promotions=uniq([text(root,test('product-promo-panel')),...[...root.querySelectorAll(part('priceBlock'))].slice(0,8).flatMap(x=>[...x.querySelectorAll('.mo-badge')].map(b=>text(b)))]);
  const returns=[...root.querySelectorAll('[class*="return"],[class*="Return"],[class*="refund"],[class*="Refund"]')].map(x=>text(x)).find(t=>t&&/возврат/i.test(t)&&t.length<200);
  const advantages=[...root.querySelectorAll(part('advantagesListItem'))].map(x=>text(x));
  p.returnPolicy=returns??advantages.find(t=>t&&/возврат/i.test(t))??null;
  p.promotionDeadline=text(root,part('promoTimer'));
  const basket=root.querySelector(test('add-to-basket-button'));
  p.available=basket&&!basket.hasAttribute('disabled')&&basket.getAttribute('aria-disabled')!=='true'?true:null;
  const cost=text(root,part('deliveryCost'))??advantages.find(t=>t&&/бесплатн.{0,15}доставк|доставк.{0,15}бесплатн/i.test(t))??null;
  p.deliveryCostLabel=cost;
  p.deliveryCostRub=cost?(/бесплатн/i.test(cost)?0:money(cost)):null;
  p.selectedOption=text(root,part('productLineParam'));
  try{const reviewUrl=new URL(href(root.querySelector(test('product-header-reviews')),u));const size=reviewUrl.searchParams.get('size');if(/^\d{3,15}$/.test(size??''))p.variantId=size;}catch{/* absent */}
  const variants=root.querySelector(test('cardtype:colors'));
  if(variants)for(const a of variants.querySelectorAll('a[href]')){
    const v=wbProductId(href(a,u));
    if(v&&!p.variants.some(x=>x.id===v))p.variants.push({id:v,url:wbProductUrl(v),label:clean(a.getAttribute('aria-label')??a.getAttribute('title'))??text(a)});
  }
  p.imageUrls=uniq([image(doc.querySelector('meta[property="og:image"]')?.getAttribute('content'),id),
    ...[...root.querySelectorAll('[data-testid="activeMainPhoto"] img, img[data-src-pb], [class*="gallery"] img')].map(x=>image(x.getAttribute('data-src-pb')??x.getAttribute('src'),id))]).slice(0,40);
  return p;
}
export function parseWbListing(doc:Document,u:URL):WbProduct[]{
  const catalog=wbCatalog(u);if(!catalog)return [];
  // The seller's recommendations live outside this primary grid.
  // Never pick a background search grid when the URL is a product overlay.
  const cards=doc.querySelectorAll('.catalog-page__content .product-card-list article.product-card[data-nm-id]');
  const out=new Map<string,WbProduct>();
  const bread=doc.querySelector('.catalog-page__breadcrumbs');
  const categories=bread?categoryLinks(bread,u):[];
  for(const card of cards){
    // Secondary carousels may be nested inside the primary result grid.
    // Reject the widget boundary, not the item's title or category.
    if(card.closest('.commonCarousel, .j-home-sale-carousel'))continue;
    const id=card.getAttribute('data-nm-id'),url=href(card.querySelector(test('product-card-link')),u),title=text(card,test('productName'));
    if(!id||wbProductId(url)!==id||!title||out.has(id))continue;
    const p=blank(id,title,'listing');
    p.brand=text(card,test('productBrand'));p.listingPriceLabel=text(card,test('product-card-current-price'));p.listingPrice=money(p.listingPriceLabel);
    p.listingPriceBasis=p.listingPrice!=null?(/^от\s|^from\s/i.test(p.listingPriceLabel??'')?'minimum':'displayed'):undefined;
    p.originalPrice=money(text(card,test('product-card-price')+' del'));p.currency=p.listingPrice!=null?'RUB':null;
    // Listing prices can have a different payment basis from the detail card.
    p.discountPercent=p.listingPriceBasis==='minimum'?null:discount(p.listingPrice,p.originalPrice);
    p.rating=rating(text(card,test('catalogCardRating')));p.ratingsCount=count(text(card,test('catalogCardCommentCount')));
    p.delivery=text(card,test('order-button'));p.sellerId=wbStoreId(u);p.categories=categories;
    p.brandUrl=catalog==='brand'?u.origin+u.pathname:null;
    p.promotions=uniq(['promoBadge','goodPriceBadge','loyaltyTaskBadge','feedbackBadge'].map(k=>text(card,test(k))));
    p.imageUrls=uniq([...card.querySelectorAll('img.j-thumbnail')].map(x=>image(x.getAttribute('data-src-pb')??x.getAttribute('src'),id)));
    out.set(id,p);
  }
  return [...out.values()];
}
export function captureWb(doc:Document,u:URL,includeListing=true):WbCapture|null{
  const kind=wbKind(u),pageKey=wbPageKey(u);if(!kind||!pageKey)return null;
  if(kind==='product'){
    const p=parseWbProduct(doc,u);if(!p)return null;
    const root=doc.querySelector('.product-page[data-testid="'+p.id+'"]')!;
    const seller=wbSellerFromProduct(root,u);
    return {kind,pageKey,catalog:null,products:[p],sellers:seller?[seller]:[]};
  }
  const seller=kind==='store'?parseWbSeller(doc,u):null;
  return {kind,pageKey,catalog:wbCatalog(u),products:includeListing?parseWbListing(doc,u):[],sellers:seller?[seller]:[]};
}
export function mergeWbProducts(before:WbProduct[],next:WbProduct[]):WbProduct[]{
  const map=new Map(before.map(p=>[p.id,p]));
  for(const p of next){
    const old=map.get(p.id);
    if(!old){map.set(p.id,p);continue;}
    if(old.source==='product'&&p.source==='listing')continue;
    if(p.source==='product'){
      // Latest price/duty/availability is authoritative. Do not resurrect old
      // mutable prices. Preserve only expanded static metadata for same article.
      const expanded=old.detailsLevel==='expanded'&&p.detailsLevel!=='expanded';
      map.set(p.id,{...p,listingPrice:p.listingPrice??old.listingPrice,categories:p.categories.length?p.categories:old.categories,
        imageUrls:uniq([...p.imageUrls,...old.imageUrls]),description:p.description??old.description,
        characteristics:expanded?old.characteristics:p.characteristics,metadataSource:p.metadataSource??old.metadataSource,detailsLevel:expanded?'expanded':p.detailsLevel});
    }else map.set(p.id,p);
  }
  return [...map.values()];
}
export function mergeWbSellers(before:WbSeller[],next:WbSeller[]):WbSeller[]{
  const map=new Map(before.map(s=>[s.id,s]));
  for(const s of next){
    const old=map.get(s.id);
    if(old?.source==='store'&&s.source==='card')map.set(s.id,{...old,name:s.name,rating:s.rating??old.rating,premium:s.premium??old.premium});
    else map.set(s.id,s);
  }
  return [...map.values()];
}
function wbJsonSpec(products:WbProduct[],sellers:WbSeller[],collection?:unknown,rate:CustomsRate|null=null){
  return {header:{schemaVersion:1,site:'Wildberries',exportedAt:new Date().toISOString(),sellers,...(collection?{collection}:{})},rows:products,
    project:(p:WbProduct)=>withCommerceQuality({...p,...compositionFromRecord(p),pricing:productPricing(p,rate)},WB_FIELDS)};
}
export function formatWbFile(products:WbProduct[],sellers:WbSeller[],format:'md'|'json',collection?:unknown,rate:CustomsRate|null=null):string|Promise<Blob>{
  return format==='json'?buildJsonCollectionBlob(wbJsonSpec(products,sellers,collection,rate)):formatWb(products,sellers,format,collection,rate);
}
export function formatWb(products:WbProduct[],sellers:WbSeller[],format:'md'|'json',collection?:unknown,rate:CustomsRate|null=null){
  if(format==='json')return formatJsonCollection(wbJsonSpec(products,sellers,collection,rate));
  const esc=(v:unknown)=>String(v).replace(/[\\|<>]/g,c=>'\\'+c).replace(/\r?\n/g,' ');
  const row=(key:string,value:unknown)=>value!=null&&value!==''?'- '+key+': '+esc(value):null;
  const fields=(p:WbProduct)=>[
    row(pricingText(productPricing(p,rate)).label,pricingText(productPricing(p,rate)).amount+' · '+pricingText(productPricing(p,rate)).payment+' · '+pricingText(productPricing(p,rate)).duty),
    row('Артикул',p.id),row('Бренд',p.brand),row('Обычная цена, ₽',p.price),row('Цена в выдаче, ₽ (условия не подтверждены)',p.listingPrice),
    row('WB Кошелёк, ₽',p.walletPrice),row('Старая цена, ₽',p.originalPrice),row('Скидка, %',p.discountPercent),
    row('Пошлина площадки, ₽',p.customsPayment),
    row('Рейтинг',p.rating),row('Оценок',p.ratingsCount),row('Вопросов',p.questionsCount),row('Доставка',p.delivery),
    row('Склад',p.warehouse),row('Стоимость доставки, ₽',p.deliveryCostRub),row('Условия доставки',p.deliveryCostLabel),row('Доступен',p.available),row('Возврат',p.returnPolicy),row('Продавец',p.sellerName),row('ID продавца',p.sellerId),
    row('Рейтинг продавца',p.sellerRating),row('Оригинал',p.originalBadge),row('Вариант',p.selectedOption),row('ID варианта',p.variantId),
    row('Акции',p.promotions.join('; ')),row('Срок акции',p.promotionDeadline),row('Источник характеристик',p.metadataSource),row('Категории',p.categories.map(x=>x.name).join(' → ')),row('Источник',p.detailsLevel),row('Замер',p.observedAt)];
  return ['# Wildberries','',...products.flatMap(p=>['## '+esc(p.title),p.url,...fields(p).filter((x):x is string=>!!x),
    ...p.characteristics.map(c=>'- '+esc(c.name)+': '+esc(c.values.join('; '))),...(p.description?['','### Описание',esc(p.description)]:[]),
    ...p.imageUrls.map(x=>'- Фото: '+x),...p.variants.map(x=>'- Вариант: '+x.url),'']),
    ...sellers.flatMap(s=>['## Продавец: '+esc(s.name),s.url,...[row('Рейтинг',s.rating),row('Оценок',s.ratingsCount),row('Продано',s.soldCount),row('Выкуп, %',s.buyoutPercent),row('На WB',s.tenure),row('Премиум',s.premium),row('Источник',s.source)].filter((x):x is string=>!!x),''])].join('\n');
}
