import type {UaeProduct,RetailPriceObservation,RetailDeliveryEstimate} from './uae-marketplaces';
import {compositionFromRecord,filled} from './commerce-quality';

/** Only the product fields explicitly allowed below are read from the
 * selected public widgets. Never export raw zone data, scripts, account
 * information, tracking tokens, selected addresses or HAR contents. */
const HOST='market.yandex.ru';
import {YANDEX_CARD_PATH,YANDEX_LISTING_PATH} from './retail-routes';
export {YANDEX_CARD_PATH,YANDEX_LISTING_PATH} from './retail-routes';
const ORGANIC='[data-auto="searchOrganic"]';
const SNIPPET='[data-zone-name="productSnippet"]';
const SECONDARY='[data-auto="searchIncut"],[data-auto="scrollbox"],[data-zone-name="premiumOffersGallery"],[data-zone-name="madvIncut"],[class*="recommend" i],aside';
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const arr=(x:unknown):unknown[]=>Array.isArray(x)?x:x==null?[]:[x];
const str=(x:unknown,max=12000):string|null=>typeof x==='string'&&x.trim()?x.replace(/\s+/g,' ').trim().slice(0,max):null;
const id=(x:unknown):string|null=>{
  if(typeof x!=='string'&&(typeof x!=='number'||!Number.isSafeInteger(x)))return null;
  return /^\d{1,24}$/.test(String(x))?String(x):null;
};
// Consume complete strings (including escaped quotes) so text resembling
// a property inside a description is never rewritten. Quote only integer
// IDs before parsing, including in browsers without reviver source context.
function parseIds(raw:string):unknown{
  if(!/\d{16}/.test(raw))return JSON.parse(raw);
  return JSON.parse(raw.replace(/("(?:oskuId|marketSku|businessId|shopId|sku)"\s*:\s*)(\d{16,24})(?=\s*[,}])|"(?:[^"\\]|\\.)*"/g,
    (token,key,digits)=>key?key+'"'+digits+'"':token));
}
function observedEvidence(p:UaeProduct):UaeProduct{
  if(p.fieldEvidence)for(const key of Object.keys(p.fieldEvidence))if(!filled((p as unknown as Record<string,unknown>)[key]))delete p.fieldEvidence[key];
  return p;
}
const amount=(x:unknown):number|null=>{
  if(typeof x==='number')return Number.isFinite(x)&&x>=0?x:null;
  if(typeof x!=='string')return null;
  const s=x.trim().replace(/[\s\u2000-\u200b\u202f\u00a0]/g,'').replace(/(?:₽|RUB|RUR)$/i,'').replace(',','.');
  if(!/^\d+(?:\.\d{1,2})?$/.test(s))return null;
  const n=Number(s);return Number.isFinite(n)&&n>=0?n:null;
};
const counter=(x:unknown)=>{const n=amount(x);return n!=null&&Number.isSafeInteger(n)?n:null;};
const score=(x:unknown)=>{const n=amount(x);return n!=null&&n<=5?n:null;};
const bool=(x:unknown):boolean|null=>x===true||x==='true'?true:x===false||x==='false'?false:null;
function url(raw:unknown,base:URL):URL|null{
  if(typeof raw!=='string'||!raw)return null;
  try{const u=new URL(raw,base);if(u.protocol!=='https:'||u.hostname!==HOST||u.username||u.password||u.port)return null;u.search='';u.hash='';return u;}catch{return null;}
}
export function yandexCardId(value:string|URL):string|null{
  try{const u=new URL(String(value));return url(u.href,u)&&YANDEX_CARD_PATH.test(u.pathname)?u.pathname.match(/\/(\d{3,24})\/?$/)?.[1]??null:null;}catch{return null;}
}
function plain(root:Element|null|undefined,max=12000):string|null{
  if(!root)return null;
  const node=root.cloneNode(true) as Element;
  node.querySelectorAll('script,style,noframes,noscript,template,button,[data-zone-name="readMoreButton"]').forEach(x=>x.remove());
  return str(node.textContent,max);
}
const read=(root:ParentNode,selector:string,max=12000)=>plain(root.querySelector(selector),max);
function data(el:Element|null|undefined):Record<string,unknown>{
  const raw=el?.getAttribute('data-zone-data');if(!raw||raw.length>65536)return {};
  try{return obj(parseIds(raw));}catch{return {};}
}
function productImage(raw:unknown,base:URL):string|null{
  if(typeof raw!=='string'||!raw)return null;
  try{const u=new URL(raw,base);if(u.protocol!=='https:'||u.hostname!=='avatars.mds.yandex.net'||u.username||u.password||u.port||!/^\/get-mpic\/[^/]+\/[^/]+\/[^/]+$/.test(u.pathname))return null;return u.origin+u.pathname;}catch{return null;}
}
function gallery(root:ParentNode|null,base:URL,structured:unknown=[]):string[]{
  const map=new Map<string,string>();
  const add=(raw:unknown)=>{const v=productImage(raw,base);if(v){const key=v.slice(0,v.lastIndexOf('/'));if(!map.has(key))map.set(key,v);}};
  for(const image of arr(structured))add(typeof image==='string'?image:obj(image).url);
  for(const image of root?.querySelectorAll('img')??[]){
    const srcset=(image.getAttribute('srcset')??'').split(',').map(s=>s.trim().split(/\s+/)[0]).filter(Boolean);
    for(const src of [...srcset.reverse(),image.getAttribute('src'),image.getAttribute('data-src')])add(src);
  }
  return [...map.values()].slice(0,100);
}
function dates(d:Record<string,unknown>):RetailDeliveryEstimate[]{
  const allowed=new Set(['ON_DEMAND','OUTLET','COURIER','PICKUP','MARKET_PICKUP','POST','DELIVERY']);
  const iso=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))?v:null;
  return arr(d.availableDelivery).slice(0,20).flatMap(raw=>{
    const row=obj(raw),type=String(row.type??''),from=iso(row.dateFrom),to=iso(row.dateTo);
    return allowed.has(type)&&(from||to)&&!(from&&to&&from>to)?[{type,dateFrom:from,dateTo:to}]:[];
  });
}
function selectedPrices(d:Record<string,unknown>,scope:Element|null,source:'listing'|'product',now:string,ld:Record<string,unknown>={}){
  const values:RetailPriceObservation[]=[];
  const add=(kind:RetailPriceObservation['kind'],raw:unknown,evidence:string)=>{
    const value=amount(raw);if(value!=null)values.push({kind,amount:value,currency:'RUB',source,evidence,observedAt:now});
    return value;
  };
  const display=scope?(read(scope,'[data-auto="snippet-price-current"],[data-auto="price-value"],[data-auto="mainPrice"]',80)??(plain(scope,200)?.match(/\d[\d\s\u00a0\u2000-\u200b\u202f]*(?:[.,]\d{1,2})?\s*(?:₽|RUB|RUR)/i)?.[0]??null)):null;
  const priceText=plain(scope,500)??'';
  const currencyProven=!!display&&/₽|RUB|RUR/i.test(display)||['RUB','RUR'].includes(String(ld.priceCurrency??''));
  if(!currencyProven)return {price:null,currency:null,originalPrice:null,displayedPrice:null,payPrice:null,discountPrice:null,basePrice:null,structuredOfferPrice:null,displayedPriceBasis:'unknown' as const,priceObservations:values};
  const displayedPrice=add('displayed',display,'dom:snippet-price-current');
  const payLabel=/пэй|ya\s*pay/i.test(priceText);
  const basePrice=add('base',d.price,'widget:price');
  const additional=arr(d.additionalPrices).map(obj);
  const uniquePrice=(type:string)=>{const v=[...new Set(additional.filter(p=>p.priceType===type).map(p=>amount(p.priceValue)).filter((n):n is number=>n!=null))];return v.length===1?v[0]!:null;};
  const pay=uniquePrice('yaBank');
  const payPrice=add('pay',pay??(payLabel?displayedPrice:null),pay!=null?'widget:additionalPrices.yaBank':'dom:labelled-pay-price');
  const discountPrice=add('discount',uniquePrice('withDiscount'),'widget:withDiscount');
  const old=scope?amount(read(scope,'[data-auto="snippet-price-old"],[data-auto="price-old"]',80)):null;
  const originalPrice=old!=null&&displayedPrice!=null&&old>displayedPrice?add('old',old,'dom:snippet-price-old'):null;
  const structuredOfferPrice=add('structured_offer',ld.price,'jsonld:offers.price');
  const displayedPriceBasis=displayedPrice!=null&&payLabel&&payPrice===displayedPrice?'ya_pay' as const:'unknown' as const;
  // A displayed Pay amount, a pre-discount base, or a structured Offer
  // amount must not masquerade as an independently verified ordinary price.
  return {price:null,currency:'RUB',originalPrice,displayedPrice,payPrice,discountPrice,basePrice,structuredOfferPrice,displayedPriceBasis,priceObservations:values};
}
function priceRoot(root:Element):Element|null{return root.querySelector('[data-zone-name="price"],[data-auto="snippet-price"],[data-auto="price-block"],[data-auto="mainPrice"]');}
function titleAnchorEl(root:Element,base:URL):Element|null{
  const title=root.querySelector('[data-auto="snippet-title"],[data-auto="snippet-title-header"]');
  const direct=title?.closest('a[href]')??title?.querySelector('a[href]')??root.querySelector('a[data-auto="snippet-link"][href]');
  if(direct){const u=url(direct.getAttribute('href'),base);if(u&&yandexCardId(u))return direct;}
  for(const a of root.querySelectorAll('h3 a[href],h2 a[href],a[href*="/card/"],a[href*="/product--"],a[href*="/product/"]')){
    if(a.closest(SECONDARY))continue;
    const u=url(a.getAttribute('href'),base);
    if(u&&yandexCardId(u))return a;
  }
  return null;
}
function titleAnchor(root:Element,base:URL):URL|null{
  const a=titleAnchorEl(root,base);
  const u=url(a?.getAttribute('href'),base);return u&&yandexCardId(u)?u:null;
}
function productRecord(root:Element,base:URL,source:'listing'|'product',now:string,ld:Record<string,unknown>={},nameOverride?:string,fallbackRoot?:Element):UaeProduct|null{
  const d=fallbackRoot?{...data(fallbackRoot),...data(root)}:data(root);
  const anchor=source==='listing'?titleAnchorEl(root,base):null;
  const u=source==='listing'?url(anchor?.getAttribute('href'),base):url(base.href,base);
  const sku=u?yandexCardId(u):null;
  if(!u||!sku)return null;
  // When oskuId is present it must match the URL card ID; modern vertical
  // search cards (e.g. merchants / marketAi) may omit data-zone-data.
  if(source==='product'?id(d.oskuId)!==sku:d.oskuId!=null&&id(d.oskuId)!==sku)return null;
  const name=nameOverride
    ??read(root,'[data-auto="snippet-title"],[data-auto="snippet-title-header"]',500)
    ??read(root,'h3,h2',500)
    ??str(anchor?.getAttribute('title')??anchor?.getAttribute('aria-label')??plain(anchor,500),500);
  if(!name)return null;
  const marketSku=id(d.marketSku??d.skuId),rating=obj(d.rating),sourceRating=source==='listing'?score(rating.rating):null;
  const images=gallery(root.querySelector('[data-zone-name="pictureGallery"]')??root,base);
  const coupons=[...root.querySelectorAll('[data-auto="text-badge"]')].map(t=>plain(t,100)).filter((t):t is string=>!!t&&/промокод|купон/i.test(t));
  const price=selectedPrices(d,priceRoot(root),source,now,obj(ld.offers));
  return observedEvidence({sku,name,url:u.href,...price,availability:bool(d.isAvailable)===true?'in_stock':bool(d.isAvailable)===false?'out_of_stock':null,
    brand:null,description:null,image:images[0]??null,images,composition:null,rating:sourceRating,reviewCount:counter(rating.numReviews),
    ratingCount:counter(rating.gradesCount),ratingScope:'unknown',ratingScopeLabel:rating.ratingType==='product'?'product':null,
    purchasesCount:counter(rating.purchaseCount),marketSku,sellerId:id(d.businessId),shopId:id(d.shopId),sellerName:null,
    stockCount:counter(d.stockItemCount??obj(d.lastStock).stockItemCount),crossBorder:bool(d.isCrossBorder),sponsored:bool(d.sponsored),
    deliveries:dates(d),couponLabels:[...new Set(coupons)],specifications:{},source,observedAt:now,parserVersion:'yandex/2',
    fieldEvidence:{sku:d.oskuId!=null?'url:card/oskuId':'url:card',marketSku:'widget:marketSku',sellerId:'widget:businessId',ratingCount:'widget:rating.gradesCount',reviewCount:'widget:rating.numReviews',deliveries:'widget:availableDelivery'}});
}
export function yandexListingProducts(doc:Document,base:URL,now=new Date().toISOString()):UaeProduct[]{
  const out:UaeProduct[]=[],seen=new Set<string>();
  const push=(p:UaeProduct|null)=>{if(p&&p.sku&&!seen.has(p.sku)){seen.add(p.sku);out.push(p);}};
  // Tier 1: primary organic wrappers (including sponsored placements in main SERP).
  const organics=[...doc.querySelectorAll(ORGANIC)];
  if(organics.length){
    for(const organic of organics){
      if(organic.closest(SECONDARY))continue;
      const cards=organic.matches(SNIPPET)?[organic]:[...organic.querySelectorAll(SNIPPET)].filter(c=>c.closest(ORGANIC)===organic&&!c.closest(SECONDARY));
      if(cards.length===1)push(productRecord(cards[0]!,base,'listing',now,{},undefined,organic));
      else if(cards.length===0)push(productRecord(organic,base,'listing',now));
    }
    return out;
  }
  // Tier 2: fallback for newer Yandex Market vertical search layouts (e.g.
  // verticalIds=marketAi,all,merchants,select) that render snippets without searchOrganic.
  const scope=doc.querySelector('[data-auto="SerpList"],[data-auto="SerpPage"],[data-zone-name="SearchSerp"],[data-zone-name="SearchResults"],main')??doc.body;
  if(!scope)return out;
  const fallbackCards=scope.querySelectorAll(`${SNIPPET},article[data-autotest-id="product-snippet"],article[data-auto="product-snippet"],article`);
  for(const card of fallbackCards){
    if(card.closest(SECONDARY))continue;
    if(card.tagName==='ARTICLE'&&card.querySelector(SNIPPET))continue;
    push(productRecord(card,base,'listing',now));
  }
  return out;
}
function structuredProduct(doc:Document,base:URL):Record<string,unknown>{
  const target=yandexCardId(base);
  const visit=(v:unknown,depth=0):Record<string,unknown>|null=>{
    if(depth>4)return null;
    if(Array.isArray(v)){for(const item of v){const found=visit(item,depth+1);if(found)return found;}return null;}
    const p=obj(v),raw=p.url??p['@id'];
    const u=typeof raw==='string'&&/^(?:https:\/\/market\.yandex\.ru)?\/(?:card\/|product--|product\/)/.test(raw)?url(raw,base):null;
    if(arr(p['@type']).includes('Product')&&u&&yandexCardId(u)===target)return p;
    return p['@graph']?visit(p['@graph'],depth+1):null;
  };
  for(const script of doc.querySelectorAll('script[type="application/ld+json"]')){
    const raw=script.textContent??'';if(raw.length>262144)continue;
    try{const found=visit(parseIds(raw));if(found)return found;}catch{/* Invalid structured data is not a product. */}
  }
  return {};
}
function specs(doc:Document):Record<string,string>{
  const out:Record<string,string>={};
  for(const root of doc.querySelectorAll('[data-auto="specs-list-minimal"],[data-apiary-widget-name="@card/SpecsListNewGrid"]')){
    for(const row of root.querySelectorAll('label')){
      const children=[...row.children],key=plain(children[0],100),value=plain(children.at(-1),12000);
      if(children.length>=2&&key&&value&&key!==value&&key!=='Артикул Маркета'&&!Object.hasOwn(out,key))out[key]=value;
    }
    for(const dt of root.querySelectorAll('dt')){const key=plain(dt,100),value=dt.nextElementSibling?.tagName==='DD'?plain(dt.nextElementSibling,12000):null;if(key&&value&&!Object.hasOwn(out,key))out[key]=value;}
  }
  return out;
}
// Digital cards and server-rendered pages may expose a single typed
// offer before the interactive widget loads. Keep seller and card identity
// independent. Do not copy SEO descriptions, seller names or arbitrary URLs.
function structuredRecord(base:URL,ld:Record<string,unknown>,now:string,title:string|null):UaeProduct|null{
  const sku=yandexCardId(base),marketSku=id(ld.sku),name=title??str(ld.name,500);
  const offers=arr(ld.offers),offer=obj(offers[0]);
  if(!sku||!marketSku||!name||offers.length!==1||!arr(offer['@type']).includes('Offer'))return null;
  if(offer.url!=null){
    const u=url(offer.url,base);if(!u||yandexCardId(u)!==sku)return null;
  }
  if(offer.sku!=null&&id(offer.sku)!==marketSku)return null;
  const seller=obj(offer.seller),link=url(seller.url??seller['@id'],base);
  const sellerId=link?.pathname.match(/^\/business--[^/]+\/(\d{1,24})\/?$/)?.[1]??null;
  const price=selectedPrices({},null,'product',now,offer);
  // A metadata-only capture can be saved on its own. The queue still
  // requires matching non-empty seller, market SKU and card ID to merge.
  return {sku,name,url:base.origin+base.pathname,marketSku,sellerId,...price,availability:null,
    brand:null,description:null,image:null,rating:null,reviewCount:null,specifications:{},source:'product',
    observedAt:now,parserVersion:'yandex/2-structured',fieldEvidence:{sku:'jsonld:Product.url or @id',
      marketSku:'jsonld:Product.sku',sellerId:'jsonld:Offer.seller business URL'}};
}
const MAIN_OFFER='[data-apiary-widget-name="@card/DefaultOfferUnified"],[data-apiary-widget-name="@card/DefaultOffer"]';
function mainOffers(doc:Document):Element[]{
  const results:Element[]=[];
  for(const root of doc.querySelectorAll(MAIN_OFFER)){
    if(root.closest(SECONDARY+','+ORGANIC))continue;
    if(root.hasAttribute('data-zone-data')&&data(root).oskuId!=null)results.push(root);
    for(const node of root.querySelectorAll(SNIPPET)){
      if(!node.closest(SECONDARY+','+ORGANIC))results.push(node);
    }
  }
  return results;
}
export function yandexProductPage(doc:Document,base:URL,now=new Date().toISOString()):UaeProduct|null{
  const target=yandexCardId(base);if(!target)return null;
  const canonical=doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
  if(canonical){const u=url(canonical,base);if(!u||yandexCardId(u)!==target)return null;}
  const ld=structuredProduct(doc,base);
  const title=read(doc,'h1[data-auto="productCardTitle"]',500)??read(doc,'main h1, h1[itemprop="name"]',500);
  const candidates=mainOffers(doc);
  const offer=candidates.find(el=>id(data(el).oskuId)===target);
  // Explicit widget conflicts must not fall through to less specific data.
  if(!offer&&candidates.length)return null;
  const name=title??str(ld.name,500);
  if(offer&&!name)return null;
  const p=offer?productRecord(offer,base,'product',now,ld,name!):structuredRecord(base,ld,now,title);
  if(!p)return null;
  const ldSku=id(ld.sku);
  if(ldSku&&p.marketSku&&ldSku!==p.marketSku)return null;
  const aggregate=obj(ld.aggregateRating),ldRating=score(aggregate.ratingValue),ldCount=counter(aggregate.ratingCount);
  const titleRating=doc.querySelector('[data-zone-name="spec"] [data-zone-name="rating"]');
  const rawRating=data(titleRating),rawCount=counter(rawRating.numGrades);
  const reviewCount=counter(rawRating.numReviews);
  p.marketSku=p.marketSku??ldSku;
  p.rating=ldRating??score(rawRating.rating);
  p.ratingCount=ldCount??rawCount;
  p.reviewCount=ldCount!=null&&rawCount!=null&&ldCount!==rawCount?null:reviewCount;
  p.ratingScope='unknown';
  p.ratingScopeLabel=rawRating.whose==='business'?'business':rawRating.whose==='product'?'product':null;
  p.brand=str(obj(ld.brand).name??ld.brand,150);
  const desc=doc.querySelector('[data-apiary-widget-name="@card/AboutDescriptionV2"] [data-zone-name="description"]');
  // JSON-LD description on this provider can be SEO boilerplate.
  p.description=plain(desc);
  p.specifications=specs(doc);
  p.composition=compositionFromRecord(p).composition;
  p.images=gallery(doc.querySelector('[data-apiary-widget-name="@card/MediaViewerManager"] [data-zone-name="pictureGallery"]'),base,ld.image);
  p.image=p.images[0]??p.image;
  const offers=arr(ld.offers);
  const availability=offers.length===1?obj(offers[0]).availability:null;
  if(availability==='https://schema.org/InStock'||availability==='http://schema.org/InStock')p.availability='in_stock';
  else if(availability==='https://schema.org/OutOfStock'||availability==='http://schema.org/OutOfStock')p.availability='out_of_stock';
  const shop=doc.querySelector('[data-auto="shop-info-block"]'),link=shop?.querySelector('[data-auto="shop-info-link"]');
  const shopUrl=url(link?.getAttribute('href'),base),business=shopUrl?.pathname.match(/^\/business--[^/]+\/(\d+)\/?$/)?.[1];
  if(shop&&business&&business===p.sellerId){
    p.sellerName=read(shop,'[data-auto="shop-info-title"]',200);
    p.sellerUrl=shopUrl!.href;
    const ratingRoot=shop.querySelector('[data-auto="shop-info-rating"]');
    p.sellerRating=score(ratingRoot?.querySelector('.ds-rating__value')?.textContent);
    const badges=[...shop.querySelectorAll('[data-auto="trust-block"]')].map(el=>plain(el,100)??'');
    p.sellerRatingCountLabel=badges.find(v=>/оценок|оценки|оценка$/i.test(v))??null;
    p.sellerOrdersLabel=badges.find(v=>/^[\d.,\sKМMкм]+ (?:заказов|заказа|заказ)$/i.test(v))??null;
    p.sellerTenureLabel=badges.find(v=>/^\d+\s+(?:год|года|лет|месяц|месяца|месяцев)\s+на Маркете$/i.test(v))??null;
    p.sellerSubscribersLabel=badges.find(v=>/^[\d.,\sKМMкм]+ подписчик(?:ов|а)?$/i.test(v))??null;
  }
  const questions=read(doc,'[data-zone-name="questionsLink"]',100)?.match(/([\d\s]+)\s+вопрос/i)?.[1];
  p.questionsCount=counter(questions);
  const purchases=[...doc.querySelectorAll('[data-zone-name="spec"] [data-zone-name="rating"]')].map(el=>plain(el,100)??'').find(v=>/купили/i.test(v));
  p.purchasesLabel=purchases&&/^[\d\s.,KМMкм]+\s+купили$/i.test(purchases)?purchases:null;
  // Preserve only generic visible coupon labels, not account-specific terms.
  const promo=read(doc,'[data-auto="universal-promo-badge"]',100);
  if(promo&&/^\d{1,2}\s*%\s*(?:промокод|купон)$/i.test(promo))p.couponLabels=[...new Set([...(p.couponLabels??[]),promo])];
  // Delivery dates come from the selected offer's typed data. A separate
  // public cost observation is read from the explicit price node only.
  // Never retain delivery address, pickup-point text or account region.
  p.deliveryCosts=[...doc.querySelectorAll('[data-auto="snippet-delivery-options"] [data-zone-name="deliveryVariant"]')].flatMap(el=>{
    const cost=amount(read(el,'.ds-valueLine',80));if(cost==null)return [];
    const label=plain(el,120)??'';
    const type=/пункт выдачи/i.test(label)?'OUTLET':/по клику/i.test(label)?'ON_DEMAND':/курьер/i.test(label)?'COURIER':null;
    return type?[{type,amount:cost,currency:'RUB'}]:[];
  });
  p.detailsStatus='unconfirmed';
  p.fieldEvidence={...p.fieldEvidence,brand:'jsonld:brand',description:'dom:AboutDescriptionV2',specifications:'dom:SpecsListNewGrid',images:'jsonld:image + dom:MediaViewerManager',rating:'jsonld:aggregateRating or title widget',ratingCount:'jsonld:aggregateRating or title widget',reviewCount:'title widget:numReviews',sellerName:'dom:shop-info-title',deliveryCosts:'dom:deliveryVariant'};
  // Do not claim an extraction source for a missing value.
  return observedEvidence(p);
}

/** Called only after parsing fails. No page content enters diagnostics. */
export function yandexDetailError(doc:Document,base:URL):string{
  const canonical=doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
  if(canonical){
    const u=url(canonical,base);
    if(!u||yandexCardId(u)!==yandexCardId(base))return 'YANDEX_CANONICAL_MISMATCH';
  }
  const candidates=mainOffers(doc);
  if(!candidates.length)return 'YANDEX_OFFER_MISSING';
  if(!candidates.some(el=>id(data(el).oskuId)===yandexCardId(base)))return 'YANDEX_CARD_MISMATCH';
  return doc.querySelector('h1[data-auto="productCardTitle"],main h1,h1[itemprop="name"]')?'YANDEX_SKU_CONFLICT':'YANDEX_TITLE_MISSING';
}
