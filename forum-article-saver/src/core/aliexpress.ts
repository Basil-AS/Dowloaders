import {buildJsonCollectionBlob,formatJsonCollection} from './json-collection';
import { safeUrl, aliKind, aliListingSource, aliProductId, aliStoreId, type AliKind, type AliListingSource } from './aliexpress-routes';
export { isAliUrl, aliKind, aliListingSource, aliProductId, aliStoreId, type AliKind, type AliListingSource } from './aliexpress-routes';
import { DOMParser as TextParser } from 'linkedom/worker';
import { productPricing,type CustomsRate } from './customs';
import { pricingText } from './price-total';
import {ALI_FIELDS,withCommerceQuality,compositionFromRecord} from './commerce-quality';
/** AliExpress.ru public marketplace snapshots. No account data or raw site state. */
export const ALI_ORIGINS = ['https://aliexpress.ru/*', 'https://www.aliexpress.ru/*'];
export type AliFormat = 'md' | 'json' | 'toon';
type Dict = Record<string, unknown>;
const obj = (v: unknown): Dict => v && typeof v === 'object' && !Array.isArray(v) ? v as Dict : {};
const arr = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const norm = (v: unknown): string => typeof v === 'string' ? v.replace(/\s+/g,' ').trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
const short = (v: unknown, max = 500): string | null => { const s = norm(v); return s && s.length <= max ? s : null; };
const digits = (v: unknown): string | null => /^\d{1,20}$/.test(norm(v)) ? norm(v) : null;
const number = (v: unknown): number | null => {
  const s = norm(v).replace(/\s/g,'').replace(',','.');
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const n = Number(s); return Number.isFinite(n) && n >= 0 ? n : null;
};
const exactCount = (v: unknown): number | null => { const n=number(v); return n!==null && Number.isSafeInteger(n) ? n : null; };
const score = (v: unknown, max=5): number | null => { const n=number(norm(v).replace(/%$/,'')); return n!==null && n<=max ? n : null; };
/** Rounded text counts are never stored as exact values. */
function countLabel(v: unknown): { count: number | null; label: string | null; approximate: boolean } {
  const label=short(v,100);
  const m=label?.match(/(\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?)\s*(тыс\.?|млн\.?|[kкmм])?(?=\s|$|\+)/i);
  if (!m) return {count:null,label,approximate:false};
  const n=number(m[1]);
  const unit=(m[2]??'').toLowerCase();
  const approximate=!!unit || /\+|более|свыше|около/i.test(label??'');
  return {count:n===null?null:Math.round(n*(/^(тыс|k|к)/.test(unit)?1000:/^(млн|m|м)/.test(unit)?1000000:1)),label,approximate};
}
const money = (s: unknown): number | null => {
  const m=norm(s).match(/(\d[\d ]*(?:[.,]\d{1,2})?)\s*₽/);
  const n=number(m?.[1]); return n!==null && n<=1e9?n:null;
};
const cls = (token: string) => '[class*="' + token + '__"]';
const one = (root: ParentNode, token: string) => root.querySelector(cls(token));
const all = (root: ParentNode, token: string) => Array.from(root.querySelectorAll(cls(token)));
const txt = (el: Element | null | undefined): string => norm(el?.textContent);
const t = (root: ParentNode, token: string) => txt(one(root,token));
const productUrl=(id:string,skuId:string|null)=>'https://aliexpress.ru/item/'+id+'.html'+(skuId?'?sku_id='+skuId:'');
const storeUrl=(id:string)=>'https://aliexpress.ru/store/'+id;
export function aliPageKey(input: string | URL | undefined): string | null {
  const u=safeUrl(input);const kind=aliKind(u??undefined);if(!u||!kind)return null;
  if(kind==='product')return productUrl(aliProductId(u)!,digits(u.searchParams.get('sku_id')));
  // A store's seller identity stays /store/<id>, but a catalog page key must
  // distinguish pagination, sorting and public filters. Do not copy opaque tracking.
  // Page identity is transient; exported product and seller URLs are canonical.
  const key=new URL(kind==='store'?storeUrl(aliStoreId(u)!):'https://aliexpress.ru'+u.pathname.replace(/\/$/,''));
  for(const name of ['SearchText','page','g','sort','SortType','categoryId','categoryIds','brandValueIds','attributeValueIds','minPrice','maxPrice','shopCategoryId']){
    const value=u.searchParams.get(name);if(value&&value.length<=500)key.searchParams.set(name,value);
  }
  return key.href;
}
function resolve(input: unknown, base: URL): URL | null {
  try{return safeUrl(new URL(norm(input),base));}catch{return null;}
}
function pageMatches(doc: Document, url: URL, kind: AliKind): boolean {
  const canonical=doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
  if(!canonical)return true;
  const u=resolve(canonical,url);
  if(!u)return false;
  if(kind==='product')return aliProductId(u)===aliProductId(url);
  if(kind==='store')return aliStoreId(u)===aliStoreId(url);
  if(aliListingSource(url)==='category'){
    if(aliListingSource(u)!=='category'||u.pathname.split('/')[2]!==url.pathname.split('/')[2])return false;
    // SEO canonical and localized filter paths may differ legitimately.
    // The catalog identity is its category ID, not its spelling or filter alias.
  }
  return true;
}
/** Traverse only the named widget tree, never arbitrary account/analytics fields. */
function widget(doc: Document, name: string): Dict {
  const script=doc.querySelector('script#__AER_DATA__[type="application/json"]');
  const raw=script?.textContent;
  if(!raw||raw.length>8_000_000)return {};
  let data:Dict; try{data=obj(JSON.parse(raw));}catch{return {};}
  const stack=arr(data.widgets).slice(0,200);let seen=0;
  while(stack.length && seen++<2500){
    const w=obj(stack.shift());
    const id=norm(w.widgetId);
    if(id.startsWith('bx/'+name+'/'))return obj(w.props);
    stack.push(...arr(w.children).slice(0,200));
  }
  return {};
}
export interface AliSeller {
  storeId: string; url: string; sellerId: string|null; name: string; aliases:string[];
  official: boolean|null; top: boolean|null; topDescription: string|null;
  joinedAt: string|null; ageDays:number|null; tenureText:string|null; countryCode:string|null;
  sellerRatingPercent:number|null; productRating:number|null;
  deliveredOrders:number|null; ordersPeriodText:string|null;
  reviewsCount:number|null; reviewsLabel:string|null;
  subscribers:number|null; productCount:number|null; averageShippingDays:number|null;
  ratingsDistribution:{stars:number; count:number}[]; capturedAt:string;
}
export interface AliDelivery {
  method:string|null; etaText:string|null; price:number|null; priceText:string|null;
  free:boolean|null; locationDependent:true;
}
export interface AliProduct {
  id:string; skuId:string|null; url:string; title:string; capturedAt:string;
  source:'product'|'listing'; currency:'RUB'|null; price:number|null; couponPrice:number|null;
  originalPrice:number|null; discountPercent:number|null; couponAmount:number|null;
  plannedOffer?:string|null; couponTerms:string|null; promotionText:string|null; promoRemainingText:string|null;
  stockCount:number|null; stockSource:'promotion'|'offer'|null; customsPayment:number|null; customsApproximate:boolean|null;
  unitText:string|null; rating:number|null; ordersCount:number|null; ordersApproximate:boolean;
  ordersText:string|null; reviewCount:number|null; reviewCountApproximate:boolean;
  ratingsDistribution:{stars:number;count:number}[]; coupons:{amount:number|null;minimumOrder:number|null;terms:string|null;expiresText:string|null}[];
  brand:string|null; description:string|null; characteristics:{name:string;value:string}[];
  selectedOptions:{name:string;value:string}[];
  breadcrumbs:string[]; deliveries:AliDelivery[]; storeId:string|null;
}
export interface AliCapture {
  kind:AliKind; pageKey:string; products:AliProduct[]; sellers:AliSeller[];
  storeEnrichment?:'loaded'|'unavailable'|'rate-limited';
}
function emptyProduct(id:string,skuId:string|null,title:string,source:AliProduct['source'],now:string):AliProduct {
  return {id,skuId,url:productUrl(id,skuId),title,capturedAt:now,source,currency:null,price:null,
    couponPrice:null,originalPrice:null,discountPercent:null,couponAmount:null,couponTerms:null,
    promotionText:null,promoRemainingText:null,stockCount:null,stockSource:null,customsPayment:null,customsApproximate:null,unitText:null,
    rating:null,ordersCount:null,ordersApproximate:false,ordersText:null,reviewCount:null,reviewCountApproximate:false,ratingsDistribution:[],coupons:[],
    brand:null,description:null,characteristics:[],selectedOptions:[],breadcrumbs:[],deliveries:[],storeId:null};
}
function dateIso(v:unknown):string|null {
  const m=norm(v).match(/^(\d{2})\.(\d{2})\.(\d{4})$/);if(!m)return null;
  const iso=m[3]+'-'+m[2]+'-'+m[1];const d=new Date(iso+'T00:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===iso?iso:null;
}
function tags(root: ParentNode, prefix:string):string[] {
  return all(root,prefix).map(txt).filter(Boolean).slice(0,20);
}
function getSeller(doc:Document,url:URL,now:string,kind:AliKind):AliSeller|null{
  const shop=kind==='store'?widget(doc,'SnowShopContext'):{};
  const context=kind==='product'?widget(doc,'SnowStoreContextWidget'):{};
  const link=one(doc,'HazeProductDescription_HazeProductDescription__storeNameLink')?.getAttribute('href');
  const id=kind==='store'?aliStoreId(url):aliStoreId(resolve(context.url??link,url)??undefined);
  if(!id)return null;
  const shopUrlId=aliStoreId(resolve(shop.shopUrl,url)??undefined);
  if(kind==='store'&&shopUrlId&&shopUrlId!==id)return null;
  const domRoot=one(doc,kind==='store'?'ShopInfo_ShopInfo__root':'RedStoreInfo_Header__wrapper');
  const title=short(shop.name??context.name,160)??short(domRoot&&t(domRoot,kind==='store'?'ShopInfo_ShopInfo__title':'RedStoreInfo_Header__title'),160)
    ??short(txt(one(doc,'HazeProductDescription_HazeProductDescription__storeNameLink')),160);
  if(!title)return null;
  const ss=obj(shop.sellerStats);
  const stat=arr(context.stats).map(obj);
  const order=stat.find(s=>s.type===0 && /заказ/i.test(norm(s.description)));
  const productRating=stat.find(s=>s.type===1 && /отзыв/i.test(norm(s.description)));
  const subtitles=arr(context.subtitles).map(obj);
  const positive=obj(context.positiveReviews);
  const domTags=domRoot?tags(domRoot,kind==='store'?'ShopInfo_Tag__container':'RedStoreInfo_Tag__container'):[];
  const metrics=domRoot?all(domRoot,kind==='store'?'ShopInfo_ReviewBlock__block':'RedStoreInfo_StatItem__statItem').map(txt):[];
  const label=(re:RegExp)=>metrics.find(x=>re.test(x))??subtitles.map(s=>norm(s.value)).find(x=>re.test(x))??'';
  const percentLabel=label(/рейтинг продавца/i).match(/(\d+(?:[.,]\d+)?)\s*%/)?.[1];
  const productLabel=label(/рейтинг товаров/i).match(/(\d+(?:[.,]\d+)?)/)?.[1];
  const domOrders=countLabel(label(/заказов/i));
  const followers=countLabel(label(/подписчик/i));
  const distribution=arr(ss.sellerProductsRatings).map(obj).map(x=>({stars:exactCount(x.star),count:exactCount(x.count)}))
    .filter((x):x is {stars:number;count:number}=>x.stars!==null&&x.stars>=1&&x.stars<=5&&x.count!==null)
    .sort((a,b)=>b.stars-a.stars);
  const topDescription=short(context.description,250);
  const official=norm(shop.shopType)==='official'||domTags.some(s=>/^(official|официальный)$/i.test(s))?true:null;
  const top=domTags.some(s=>/в топе|top/i.test(s))||/топ\s+\d+%/i.test(topDescription??'')?true:null;
  const sellerDates=[...subtitles.map(s=>norm(s.value)),domRoot?txt(domRoot):''].join(' ');
  const joinedAt=dateIso(shop.shopCreateDate)??dateIso(sellerDates.match(/(?:вместе с\s+AliExpress|на AliExpress)\s+[сc]\s+(\d{2}\.\d{2}\.\d{4})/i)?.[1]);
  const ageDays=joinedAt?Math.floor((Date.parse(now)-Date.parse(joinedAt+'T00:00:00Z'))/86400000):null;
  return {storeId:id,url:storeUrl(id),sellerId:digits(shop.sellerId??context.id),name:title,aliases:[title],official,top,topDescription,
    joinedAt,ageDays:ageDays!==null&&ageDays>=0?ageDays:null,
    tenureText:short(norm(order?.description).match(/за\s+\d+\s+(?:год[а-я]*|лет|месяц[а-я]*)/i)?.[0],100),
    countryCode:/^[A-Z]{2}$/.test(norm(shop.countryCode))?norm(shop.countryCode):null,
    sellerRatingPercent:score(ss.sellerRating,100)??score(positive.percentages,100)??score(percentLabel,100),
    productRating:score(ss.productsRating)??score(productRating?.value)??score(productLabel),
    deliveredOrders:exactCount(ss.deliveredOrdersCount)??exactCount(order?.value)??(!domOrders.approximate?domOrders.count:null),
    ordersPeriodText:short(order?.description,180),reviewsCount:exactCount(ss.reviewsCount),
    reviewsLabel:short(norm(productRating?.description).match(/^\S+\s+отзывов/i)?.[0],100),
    subscribers:exactCount(shop.subsCount??context.subscribersCount)??(!followers.approximate?followers.count:null),
    productCount:exactCount(ss.productsCount)??exactCount(norm(context.totalGoodsFormatted).match(/^(\d+)\s+(?:goods|товар)/i)?.[1]),
    averageShippingDays:exactCount(ss.averageShippingTimeDays),ratingsDistribution:distribution,capturedAt:now};
}
function descriptionText(root:Node|null):string|null{
  if(!root)return null;
  // Text only: avoid serializing HTML, scripts, iframe content or tracking URLs.
  const chunks:string[]=[];let total=0;
  const walk=(n:Node,depth=0)=>{
    if(total>=150000||depth>64)return;
    if(n.nodeType===3){const v=n.textContent??'';chunks.push(v);total+=v.length;return;}
    if(n.nodeType===11){for(const child of n.childNodes)walk(child,depth+1);return;}
    if(n.nodeType!==1)return;
    const e=n as Element;
    if(/^(SCRIPT|STYLE|IFRAME|NOSCRIPT|BUTTON|FORM|INPUT|TEXTAREA|VIDEO|SVG)$/i.test(e.tagName))return;
    if(/^(P|DIV|LI|BR|H[1-6]|TR|SECTION)$/i.test(e.tagName))chunks.push('\n');
    for(const child of e.childNodes)walk(child,depth+1);
    if(/^(P|DIV|LI|H[1-6]|TR|SECTION)$/i.test(e.tagName))chunks.push('\n');
  };
  walk(root);const out=chunks.join('').slice(0,150000).replace(/[^\S\n]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
  return out||null;
}
const deliveryDate=/(?:(?:до|с)\s+)?\d{1,2}(?:\s*[–—-]\s*\d{1,2})?\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)|до\s+\d+\s+(?:дней|дня)|сегодня|завтра|послезавтра/i;
function delivery(method:string|null,eta:string|null,cost:string|null):AliDelivery|null{
  if(!method&&!eta&&!cost)return null;
  const free=/бесплатно|free shipping/i.test(cost??'');
  const price=free?0:money(cost);
  return {method,etaText:eta,price,priceText:cost,free:free?true:price!==null?false:null,locationDependent:true};
}
export function parseAliProduct(doc:Document,url:URL,now=new Date()):AliProduct|null{
  const id=aliProductId(url);if(!id||!pageMatches(doc,url,'product'))return null;
  const p=widget(doc,'GlowAsyncProductContextWidget');
  // Some local catalogue URLs carry the 1_ namespace while the widget
  // can expose the numeric part. Retain the namespace in public links/keys.
  const widgetId=norm(p.id);
  if(/^(?:1_)?\d{6,20}$/.test(widgetId)&&widgetId!==id&&widgetId!==id.replace(/^1_/,''))return null;
  const title=short(t(doc,'HazeProductDescription_HazeProductDescription__name'),500)??short(p.name,500);
  if(!title)return null;
  const skuId=digits(url.searchParams.get('sku_id'))??digits(p.activeSkuId);
  if(skuId&&digits(p.activeSkuId)&&skuId!==digits(p.activeSkuId))return null;
  const r=emptyProduct(id,skuId,title,'product',now.toISOString());
  const stateMatchesSku=!skuId||!digits(p.activeSkuId)||skuId===digits(p.activeSkuId);
  const pr=stateMatchesSku?obj(p.price):{};
  const priceRoot=one(doc,'HazeProductPrice_SnowPrice__container');
  if(priceRoot){
    r.price=money(t(priceRoot,'HazeProductPrice_SnowPrice__mainM'))??money(t(priceRoot,'HazeProductPrice_SnowPrice__mainS'));
    r.couponPrice=money(t(priceRoot,'HazeProductPrice_SnowPrice__priceWithCoupon'));
    r.originalPrice=money(t(priceRoot,'HazeProductPrice_SnowPrice__secondPrice'));
    const discount=t(priceRoot,'HazeProductPrice_SnowPrice__discountPercent').match(/(\d{1,3})\s*%/)?.[1];
    r.discountPercent=score(discount,100);
    r.couponTerms=short(t(priceRoot,'HazeProductPrice_SnowPrice__tooltipBox'),350);
    r.couponAmount=money(t(priceRoot,'HazeProductPrice_SnowPrice__priceWithCouponSubText'))??money(r.couponTerms);
    const promo=t(priceRoot,'HazeProductPrice_SnowPrice__flashSale');
    r.promoRemainingText=short(t(priceRoot,'HazeProductPrice_SnowPrice__flashSaleTimer'),40);
    r.promotionText=short(promo.replace(/\d{1,4}:\d{2}:\d{2}/g,'').trim(),100);
    // Keep the advertised date and amount together, separate from today's price.
    const dated = Array.from(priceRoot.querySelectorAll('span,div,p'))
      .map(el => txt(el)).filter(value => value.length <= 240 && /₽/.test(value) &&
        /(?:с|от)\s+\d{1,2}(?:[./]\d{1,2}|\s+(?:январ|феврал|март|апрел|мая|июн|июл|август|сентябр|октябр|ноябр|декабр))|будет стоить|цена с \d/i.test(value))
      .sort((a,b) => a.length-b.length);
    r.plannedOffer = dated[0] ?? null;
    r.stockCount=exactCount(t(priceRoot,'HazeProductPrice_SnowPrice__blockPromoTags').match(/Осталось\s+(\d[\d ]*)\s*шт/i)?.[1]);
    if(r.stockCount!==null)r.stockSource='promotion';
  }
  r.price??=money(pr.formattedActivityPrice)??money(pr.formattedPrice);
  r.originalPrice??=money(pr.formattedPrice)!==r.price?money(pr.formattedPrice):null;
  if(r.stockCount===null&&stateMatchesSku){r.stockCount=exactCount(obj(p.quantity).totalCount);if(r.stockCount!==null)r.stockSource='offer';}
  const customs=t(doc,'HazeProductPrice_HazeProductPrice__customsFee');
  if(/таможенн/i.test(customs)){
    r.customsPayment=money(customs);r.customsApproximate=r.customsPayment!==null?/[≈~]|примерн/i.test(customs):null;
  }
  const mainPrice=one(doc,'HazeProductPrice_HazeProductPrice__wrap');
  const unit=txt(mainPrice).match(/Цена за\s+\d+\s+(?:штук[ауи]?|единиц[ауы]?)/i)?.[0];
  r.unitText=short(unit,100);
  if(r.price!==null||r.couponPrice!==null||r.customsPayment!==null)r.currency='RUB';
  r.rating=score(t(doc,'HazeProductDescription_HazeProductDescription__ratingWrap'))??score(obj(p.rating).middle);
  const reviewText=all(doc,'HazeProductDescription_HazeProductDescription__anchorLink').map(txt).find(x=>/отзыв/i.test(x));
  const reviews=countLabel(reviewText);
  r.reviewCount=reviews.count??(obj(p.rating).middle!=null?exactCount(p.reviews):null);
  r.reviewCountApproximate=reviews.approximate;
  // Match explicitly active stars with the corresponding displayed counts.
  for(const section of all(doc,'GlowReviewsProductRating_AdditionalSection__additionalSection')){
    const groups=all(section,'GlowReviewsProductRating_StarGroup__starGroup');
    const values=all(section,'GlowReviewsProductRating_GradeCount__gradeCountValue');
    if(groups.length!==5||values.length!==5)continue;
    const dist=groups.map((g,i)=>({stars:all(g,'GlowReviewsProductRating_StarGroup__starActive').length,count:exactCount(txt(values[i]))}));
    if(new Set(dist.map(x=>x.stars)).size===5&&dist.every(x=>x.stars>=1&&x.stars<=5&&x.count!==null)){
      r.ratingsDistribution=dist as {stars:number;count:number}[];break;
    }
  }
  for(const card of all(doc,'haze-coupon_HazeCoupon__container').slice(0,30)){
    const terms=short(t(card,'haze-coupon_HazeCoupon__description'),250);
    const amount=money(t(card,'haze-coupon_HazeCoupon__priceText'));
    const expiresText=short(t(card,'haze-coupon_HazeCoupon__timeText'),100)??short(t(card,'haze-coupon_HazeCoupon__timer'),100);
    const minimumOrder=terms&&/при заказе от/i.test(terms)?money(terms):null;
    const coupon={amount,minimumOrder,terms,expiresText};
    if(amount!==null&&!r.coupons.some(x=>JSON.stringify(x)===JSON.stringify(coupon)))r.coupons.push(coupon);
  }
  const orders=countLabel(t(doc,'HazeProductDescription_HazeProductDescription__buyCounter')||obj(p.tradeInfo).formatTradeCount);
  r.ordersCount=exactCount(obj(p.tradeInfo).tradeCount)??orders.count;
  r.ordersApproximate=exactCount(obj(p.tradeInfo).tradeCount)===null&&orders.approximate;r.ordersText=orders.label;
  const specs=new Map<string,string>();
  for(const item of all(doc,'HazeProductCharacteristics_ProductCharacteristicsItem__item').slice(0,400)){
    const name=short(t(item,'HazeProductCharacteristics_ProductCharacteristicsItem__name'),160);
    const nameContainer=one(item,'HazeProductCharacteristics_ProductCharacteristicsItem__nameContainer');
    const value=short(Array.from(item.children).filter(x=>x!==nameContainer).map(txt).join(' '),2000);
    if(name&&value)specs.set(name,value);
  }
  // Hydrated widget snapshots can expose text metadata before the section is
  // mounted. Read only named, bounded fields; DOM values take precedence.
  if(stateMatchesSku)for(const item of arr(p.characteristics).slice(0,400)){
    const c=obj(item),name=short(c.name,160),value=short(c.value,2000)??short(arr(c.values).map(v=>norm(v)).filter(Boolean).join('; '),2000);
    if(name&&value&&!specs.has(name))specs.set(name,value);
  }
  r.characteristics=[...specs].map(([name,value])=>({name,value}));
  r.brand=r.characteristics.find(s=>/^(?:Название бренда|Бренд)$/i.test(s.name))?.value??null;
  r.description=descriptionText(one(doc,'SnowProductContent_SnowProductContent__content'));
  if(!r.description&&stateMatchesSku&&typeof p.description==='string'&&p.description.length<=300000&&!/^\s*https?:\/\//i.test(p.description)){
    // linkedom is a data-only parser: no browsing context, scripts, resource
    // loads, or insertion of untrusted markup into the actual document.
    const parsed=new TextParser().parseFromString('<html><body>'+p.description+'</body></html>','text/html');
    r.description=descriptionText(parsed.body as unknown as Node);
  }
  r.selectedOptions=all(doc,'SnowSku_SkuPropertyItem__propNameWrap').map(txt).slice(0,40).map(s=>{
    const i=s.indexOf(':');return {name:i>0?s.slice(0,i).trim():'',value:i>0?s.slice(i+1).trim():''};
  }).filter(x=>x.name&&x.value&&x.name.length<=100&&x.value.length<=300);
  r.breadcrumbs=all(doc,'SeoRedBreadcrumbs_BreadcrumbsElement__text').map(txt).filter(s=>s&&s!=='...'&&s!=='AliExpress').slice(0,25);
  for(const item of all(doc,'RedProductDelivery_DeliveryMethodItem__item').slice(0,25)){
    const method=short(t(item,'RedProductDelivery_DeliveryMethodItem__groupName'),100);
    const date=txt(one(item,'RedProductDelivery_DeliveryMethodItem__datePrice'));
    const eta=short(date.match(deliveryDate)?.[0],100);
    const cost=short(t(item,'RedProductDelivery_DeliveryMethodItem__price'),100);
    const v=delivery(method,eta,cost);
    if(v&&!r.deliveries.some(d=>JSON.stringify(d)===JSON.stringify(v)))r.deliveries.push(v);
  }
  const storeContext=widget(doc,'SnowStoreContextWidget');
  const storeLink=one(doc,'HazeProductDescription_HazeProductDescription__storeNameLink')?.getAttribute('href');
  r.storeId=getSeller(doc,url,now.toISOString(),'product')?.storeId??aliStoreId(resolve(storeContext.url??storeLink,url)??undefined);
  return r;
}
/** The result grid defines scope. Discovery never depends on successful price/title parsing. */
export function parseAliListing(doc:Document,url:URL,now=new Date()):AliProduct[]{
  const kind=aliKind(url),source=aliListingSource(url);if(!source)return [];
  // The actual December 2026 category and store documents use different
  // feed components. Scope each page to its primary feed; never scan all links
  // or accidentally enqueue sidebar recommendations. Older categories may
  // still use the search feed, so fall back only when the SEO feed is absent.
  const selectors=source==='store'?['CustomSearchProductFeed_List__grid']:
    source==='category'?['RedSeoProductFeed_List__grid','SnowSearchProductFeed_List__grid']:
    ['SnowSearchProductFeed_List__grid'];
  let grids:Element[]=[];
  for(const selector of selectors){grids=all(doc,selector);if(grids.length)break;}
  const out:AliProduct[]=[];
  for(const grid of grids)for(const card of Array.from(grid.querySelectorAll('a[href]'))){
    const u=resolve(card.getAttribute('href'),url);const id=aliProductId(u??undefined);if(!u||!id)continue;
    const sku=digits(u.searchParams.get('sku_id'));
    // Ignore navigation or image-only links when another link for the same card has data.
    const leafElements=Array.from(card.querySelectorAll('div,span,p,h2,h3,s,del,strong,b')).filter(e=>!e.querySelector('div,span,p,h2,h3,s,del,strong,b'));
    const leaves=leafElements.map(txt).filter(Boolean);
    const looksLikeTitle=(s:string|null):s is string=>!!s&&s.length>=5&&/[\p{L}]/u.test(s)&&
      !deliveryDate.test(s)&&!/^(?:рекомендуем|бесплатно|доставк|купили|скидка|в корзину|купить)/i.test(s)&&!/[₽]|с купоном|заказов/i.test(s);
    const title=[card,...Array.from(card.querySelectorAll('[title]'))].map(e=>short(e.getAttribute('title'),500)).find(looksLikeTitle)
      ??Array.from(card.querySelectorAll('h2,h3,[class*="__title__"],[class*="__name__"]')).map(e=>short(txt(e),500)).find(looksLikeTitle)
      ??[...leaves].sort((a,b)=>b.length-a.length).map(s=>short(s,500)).find(looksLikeTitle)
      ??Array.from(card.querySelectorAll('img[alt]')).map(e=>short(e.getAttribute('alt'),500)).find(looksLikeTitle)
      ??null;
    const allAmounts=leafElements.map(e=>({e,text:txt(e)})).filter(x=>/^\d[\d ,.]*\s*₽$/.test(x.text));
    const couponAmount=allAmounts.find(x=>!!x.e.closest('[class*="priceWithCoupon"],[class*="couponPrice"]')||
      /^\s*с купоном/i.test(txt(x.e.nextElementSibling)));
    const amounts=allAmounts.filter(x=>x!==couponAmount);
    const discount=leaves.find(s=>/^[-−]\s*\d{1,3}\s*%$/.test(s));
    const r=emptyProduct(id,sku,title??('Товар '+id),'listing',now.toISOString());
    r.couponPrice=money(leaves.find(s=>/₽\s*с купоном/i.test(s)))??money(couponAmount?.text);
    const old=amounts.find(x=>!!x.e.closest('s,del,[class*="oldPrice"],[class*="originalPrice"],[class*="crossedPrice"],[class*="strikePrice"]')||
      !!x.e.closest('[style*="text-decoration"][style*="line-through"]'));
    const current=amounts.find(x=>!!x.e.closest('[class*="currentPrice"],[class*="finalPrice"],[class*="mainPrice"],[class*="salePrice"]')&&x!==old);
    const other=amounts.filter(x=>x!==old);
    r.discountPercent=discount?score(discount.replace(/[-−%\s]/g,''),100):null;
    // Real cards may put the crossed-out amount before OR after the
    // current amount. Prefer explicit strike-through; infer a pair only
    // when it is consistent with the displayed percentage.
    if(!old&&!current&&discount&&amounts.length===2){
      const values=amounts.map(x=>money(x.text)).filter((v):v is number=>v!==null);
      if(values.length===2){
        const lower=Math.min(...values),higher=Math.max(...values);
        const shown=r.discountPercent;
        if(higher>0&&shown!==null&&Math.abs((1-lower/higher)*100-shown)<=1){
          r.originalPrice=higher;r.price=lower;
        }
      }
    }else{
      r.originalPrice=money(old?.text);r.price=money(current?.text??other[0]?.text);
    }
    if(r.price!==null||r.couponPrice!==null)r.currency='RUB';
    r.rating=score(leaves.find(s=>/^[0-5](?:[.,]\d{1,2})?$/.test(s)));
    const o=countLabel(leaves.find(s=>/купили|заказов/i.test(s)));
    r.ordersCount=o.count;r.ordersApproximate=o.approximate;r.ordersText=o.label;
    const eta=leaves.find(s=>deliveryDate.test(s));
    const d=leaves.find(s=>/бесплатно|доставк/i.test(s));
    if(eta||d){
      const label=[eta,d].filter(Boolean).join(' ');
      const cost=/бесплатно/i.test(label)?'Бесплатно':short(label.match(/(?:от\s+)?\d[\d ]*(?:[.,]\d{1,2})?\s*₽/i)?.[0],100);
      const v=delivery(null,short(eta?.match(deliveryDate)?.[0],100),cost);
      if(v){if(/^от\s/i.test(cost??''))v.price=null;r.deliveries.push(v);}
    }
    r.storeId=kind==='store'?aliStoreId(url):null;
    // Keep an ID-only discovery, but prefer a richer duplicate within the grid.
    const index=out.findIndex(x=>x.id===id&&x.skuId===sku);
    if(index>=0){if(out[index]!.title==='Товар '+id&&title)out[index]=r;continue;}
    out.push(r);
  }
  return out;
}
export function captureAli(doc:Document,url:URL,includeListing=false,now=new Date()):AliCapture|null{
  const kind=aliKind(url),pageKey=aliPageKey(url);
  if(!kind||!pageKey||!pageMatches(doc,url,kind))return null;
  const p=kind==='product'?parseAliProduct(doc,url,now):null;
  const s=getSeller(doc,url,now.toISOString(),kind);
  return {kind,pageKey,products:kind==='product'?(p?[p]:[]):includeListing?parseAliListing(doc,url,now):[],sellers:s?[s]:[]};
}
const productKey=(p:AliProduct)=>p.id+':'+(p.skuId??'');
export function mergeAliProducts(previous:AliProduct[], incoming:AliProduct[]):AliProduct[]{
  const map=new Map<string,AliProduct>();
  const fullIds=new Set<string>();
  for(const p of [...previous,...incoming]){
    const key=productKey(p),old=map.get(key);
    if(old?.source==='product'&&p.source==='listing')continue;
    if(p.source==='listing'&&!p.skuId&&fullIds.has(p.id))continue;
    if(p.source==='product')fullIds.add(p.id);
    if(p.source==='product'&&p.skuId&&map.get(p.id+':')?.source==='listing')map.delete(p.id+':');
    // Keep only stable enrichment; do not carry old price, coupon, duty or delivery onto a new snapshot.
    map.set(key,old?{...p,description:p.description??old.description,characteristics:p.characteristics.length?p.characteristics:old.characteristics,
      breadcrumbs:p.breadcrumbs.length?p.breadcrumbs:old.breadcrumbs,brand:p.brand??old.brand,storeId:p.storeId??old.storeId}:p);
  }
  return [...map.values()];
}
export function mergeAliSellers(previous:AliSeller[],incoming:AliSeller[]):AliSeller[]{
  const map=new Map(previous.map(s=>[s.storeId,s]));
  for(const s of incoming){
    const old=map.get(s.storeId);
    map.set(s.storeId,old?{...old,...Object.fromEntries(Object.entries(s).filter(([,v])=>v!==null&&v!==undefined&&(!Array.isArray(v)||v.length>0))),
      name:old.joinedAt&&!s.joinedAt?old.name:s.name,aliases:[...new Set([...(old.aliases??[old.name]),...(s.aliases??[s.name])])],
    } as AliSeller:s);
  }
  return [...map.values()];
}
export interface AliCollectionSummary {discovered:number;productsRead:number;productsComplete?:number;productsPartial?:number;storesRead:number;pending:number;failed:number;phase:string;lastError?:string|null}
export const ALI_READ_CODES=['OK','PARTIAL','HTML_SHELL','DETAILS_MISSING','IDENTITY_MISMATCH','SKU_MISMATCH','SKU_UNVERIFIED','REDIRECTED','VERIFICATION','HTTP_ERROR','NOT_HTML','TOO_LARGE','NAVIGATED','REQUEST_FAILED','TAB_UNAVAILABLE','CANCELLED'] as const;
export type AliReadCode=typeof ALI_READ_CODES[number];
export interface AliReadDiagnostic {
  code:AliReadCode;status?:number;bytes?:number;context?:boolean;skeleton?:boolean;price?:boolean;description?:boolean;characteristics?:boolean;identity?:'url'|'canonical'|'widget'|'sku'|'sku-unverified'|'redirect';
}
export interface AliFetchResult {capture?:AliCapture;error?:string;blocked?:boolean;retryAfterMs?:number;diagnostic?:AliReadDiagnostic}
export function hasAliDetails(p:AliProduct|undefined):boolean {
  return !!p&&p.source==='product'&&(p.price!=null||p.couponPrice!=null||!!p.description||p.characteristics.length>0);
}
export function completeAliProduct(p:AliProduct|undefined):boolean{
  return !!p&&p.source==='product'&&(p.price!=null||p.couponPrice!=null)&&!!p.description&&p.characteristics.length>0;
}
/** Route validation is directional: an omitted requested SKU may resolve to
 * a selected SKU, but an explicitly requested different SKU is never accepted.
 * Trusted www/non-www canonical aliases are allowed; product IDs stay exact. */
export function aliRequestMismatch(expected:string|URL,actual:string|URL):AliReadCode|null{
  const a=safeUrl(expected),b=safeUrl(actual),kind=aliKind(a??undefined);
  if(!a||!b||!kind||kind==='listing'||!aliKind(b))return 'REDIRECTED';
  if(kind!==aliKind(b)||(kind==='product'?aliProductId(a)!==aliProductId(b):aliStoreId(a)!==aliStoreId(b)))return 'IDENTITY_MISMATCH';
  if(kind==='product'){
    const wanted=digits(a.searchParams.get('sku_id')),got=digits(b.searchParams.get('sku_id'));
    if(wanted&&got&&wanted!==got)return 'SKU_MISMATCH';
  }
  return null;
}
export function aliRequestFailure(code:AliReadCode):AliFetchResult{
  return {error:code==='SKU_MISMATCH'?'AliExpress: выбран другой SKU':code==='SKU_UNVERIFIED'?'AliExpress: выбранный SKU не подтверждён':code==='REDIRECTED'?'AliExpress: перенаправление за пределы ожидаемой карточки':'AliExpress: открыт другой товар или магазин',
    ...(code==='REDIRECTED'?{blocked:true}:{}),
    diagnostic:{code,identity:code==='SKU_MISMATCH'?'sku':code==='SKU_UNVERIFIED'?'sku-unverified':code==='REDIRECTED'?'redirect':'url'}};
}
/** Rebind a verified observation to the queued URL, not the redirect target.
 * If an explicit SKU disappears from the URL, the actual widget must prove it. */
export function inspectAliRequest(doc:Document,expected:string|URL,actual:string|URL):AliFetchResult{
  const mismatch=aliRequestMismatch(expected,actual);
  if(mismatch)return aliRequestFailure(mismatch);
  const target=new URL(String(expected)),here=new URL(String(actual));
  const wanted=digits(target.searchParams.get('sku_id'));
  const got=digits(here.searchParams.get('sku_id'));
  let result=inspectAliDocument(doc,here);
  if(result.blocked)return result;
  if(aliKind(target)==='product'&&wanted&&!got){
    const state=digits(widget(doc,'GlowAsyncProductContextWidget').activeSkuId);
    if(state!==wanted)return aliRequestFailure(state?'SKU_MISMATCH':'SKU_UNVERIFIED');
    here.searchParams.set('sku_id',wanted);
    result=inspectAliDocument(doc,here);
  }
  return result.capture?{...result,capture:{...result.capture,pageKey:aliPageKey(target)!}}:result;
}
/** Inspect only public field presence and identity. Never export raw HTML or widget state. */
export function inspectAliDocument(doc:Document,url:URL):AliFetchResult{
  const kind=aliKind(url);
  const title=doc.title;
  // Browser navigation cannot expose HTTP status to the parser; recognize
  // explicit server error pages without scraping or replaying verification.
  if(/^(?:HTTP\s*)?(?:429\b|too many requests\b|403\b|forbidden\b)/i.test(title.trim()))
    return {error:'AliExpress: сервер ограничил доступ',blocked:true,diagnostic:{code:'VERIFICATION'}};
  if(/captcha|access denied|проверка безопасности|подтвердите, что вы|verify you are human/i.test(title)||!!doc.querySelector('iframe[src*="captcha"],form[action*="captcha"]'))
    return {error:'AliExpress verification required',blocked:true,diagnostic:{code:'VERIFICATION'}};
  if(!kind||kind==='listing'||!pageMatches(doc,url,kind))return {error:'AliExpress document identity mismatch',diagnostic:{code:'IDENTITY_MISMATCH',identity:'canonical'}};
  const context=kind==='product'?widget(doc,'GlowAsyncProductContextWidget'):widget(doc,'SnowShopContext');
  const requestedSku=digits(url.searchParams.get('sku_id')),actualSku=digits(context.activeSkuId);
  if(kind==='product'&&requestedSku&&actualSku&&requestedSku!==actualSku)return {error:'AliExpress selected SKU mismatch',diagnostic:{code:'SKU_MISMATCH',identity:'sku'}};
  const id=norm(context.id);
  if(kind==='product'&&/^(?:1_)?\d{6,20}$/.test(id)&&id!==aliProductId(url)&&id!==aliProductId(url)?.replace(/^1_/,''))return {error:'AliExpress product identity mismatch',diagnostic:{code:'IDENTITY_MISMATCH',identity:'widget'}};
  const capture=captureAli(doc,url,false);
  const p=capture?.products[0];
  const skeleton=!!doc.querySelector('[class*="HazeProductPrice_Skeleton"]');
  const diagnostic:AliReadDiagnostic={code:'OK',context:Object.keys(context).length>0,skeleton,
    price:p?.price!=null||p?.couponPrice!=null,description:!!p?.description,characteristics:!!p?.characteristics.length};
  if(kind==='product'?!hasAliDetails(p):!capture?.sellers.length){
    // December 8 HAR: matching product/SKU, real title, null context.price,
    // empty description/specifications, and a HazeProductPrice_Skeleton.
    diagnostic.code=kind==='product'&&p&&(skeleton||(diagnostic.context&&context.price==null))?'HTML_SHELL':'DETAILS_MISSING';
    return {error:diagnostic.code==='HTML_SHELL'?'AliExpress: данные карточки ещё не загружены':'AliExpress: подробности карточки недоступны',diagnostic};
  }
  if(kind==='product'&&!completeAliProduct(p))diagnostic.code='PARTIAL';
  return {capture:capture!,diagnostic};
}
export const describeAli=(item:AliProduct)=>({title:item.title,id:item.id,categories:item.breadcrumbs});
export const aliJsonHeader=(collection?:AliCollectionSummary)=>({schemaVersion:1,marketplace:'aliexpress.ru',exportedAt:new Date().toISOString(),...(collection?{collection}:{})});
export const aliSellerMissingFields=(s:AliSeller)=>({storeId:s.storeId,missingFields:[!s.joinedAt?'joinedAt':null,s.sellerRatingPercent===null?'sellerRatingPercent':null,s.productRating===null?'productRating':null,s.deliveredOrders===null?'deliveredOrders':null,s.reviewsCount===null?'reviewsCount':null,s.subscribers===null?'subscribers':null,s.averageShippingDays===null?'averageShippingDays':null].filter(Boolean)});
export const aliJsonProject=(rate:CustomsRate|null)=>(product:AliProduct)=>{
    const p=withCommerceQuality({...product,...compositionFromRecord(product),pricing:productPricing(product,rate)},ALI_FIELDS);
    return {...p,detailsStatus:p.source==='listing'?'listing':completeAliProduct(p)?'complete':'partial',priceWithCustoms:p.price!==null&&p.customsPayment!==null?p.price+p.customsPayment:null,
      couponPriceWithCustoms:p.couponPrice!==null&&p.customsPayment!==null?p.couponPrice+p.customsPayment:null,
      missingFields:[p.price===null?'price':null,p.rating===null?'rating':null,p.ordersCount===null?'ordersCount':null,
        p.reviewCount===null?'reviewCount':null,!p.description?'description':null,!p.characteristics.length?'characteristics':null,
        !p.deliveries.length?'deliveries':null,!p.storeId?'storeId':null,p.customsPayment===null?'customsPayment':null,p.couponPrice===null?'couponPrice':null,...Object.entries(p.dataQuality.fieldStates).filter(([,s])=>s!=='present').map(([key])=>key)].filter(Boolean)};
  };
function aliJsonSpec(products:AliProduct[],sellers:AliSeller[],collection?:AliCollectionSummary,rate:CustomsRate|null=null){
  return {header:{...aliJsonHeader(collection),sellers,sellerMissingFields:sellers.map(aliSellerMissingFields)},rows:products,project:aliJsonProject(rate)};
}
export function formatAliFile(products:AliProduct[],sellers:AliSeller[],format:AliFormat,collection?:AliCollectionSummary,rate:CustomsRate|null=null):string|Promise<Blob>{
  return (format==='json'||format==='toon')?buildJsonCollectionBlob(aliJsonSpec(products,sellers,collection,rate),undefined,format):formatAli(products,sellers,format,collection,rate);
}
const aliMarkdownEscape=(v:unknown)=>String(v??'—').replace(/[\\*_<>|\u0060\[\]]/g,'\\$&').replace(/[\r\n]+/g,' ');
const aliMarkdownRub=(v:number|null)=>v===null?'—':v.toLocaleString('ru-RU')+' ₽';
const aliMarkdownCount=(v:number|null,a=false)=>v===null?'—':(a?'≈ ':'')+v.toLocaleString('ru-RU');
export function aliMarkdownHeader(sellerCount:number,collection?:AliCollectionSummary){
  return ['# AliExpress — экспорт товаров','','Цены, купоны, таможенная пошлина и доставка — снимок страницы, а не гарантированная сумма заказа.','',
    ...(collection?['Сбор: карточек '+collection.productsRead+'/'+collection.discovered+', полных '+(collection.productsComplete??collection.productsRead)+', неполных '+(collection.productsPartial??0)+', магазинов '+collection.storesRead+', ожидают '+collection.pending+', ошибок '+collection.failed+'.','','']:[]),
    '## Магазины ('+sellerCount+')',''];
}
export function aliMarkdownSeller(s:AliSeller){
  return ['### '+aliMarkdownEscape(s.name),'- ID: '+s.storeId,'- URL: '+s.url,
    '- Статус: '+[s.official?'официальный':null,s.top?'в топе':null,s.topDescription].filter(Boolean).join(' · '),
    '- На AliExpress с: '+aliMarkdownEscape(s.joinedAt)+'; '+aliMarkdownEscape(s.tenureText),'- Возраст магазина (дней на дату снимка): '+aliMarkdownEscape(s.ageDays),
    '- Страна/регион магазина: '+aliMarkdownEscape(s.countryCode),'- Рейтинг продавца: '+(s.sellerRatingPercent??'—')+'%',
    '- Рейтинг товаров: '+aliMarkdownEscape(s.productRating),'- Доставленных заказов: '+aliMarkdownCount(s.deliveredOrders),
    '- Период заказов: '+aliMarkdownEscape(s.ordersPeriodText),'- Отзывы: '+aliMarkdownCount(s.reviewsCount)+'; '+aliMarkdownEscape(s.reviewsLabel),
    '- Подписчики: '+aliMarkdownCount(s.subscribers),'- Товаров: '+aliMarkdownCount(s.productCount),'- Среднее время отправки, дней: '+aliMarkdownEscape(s.averageShippingDays),
    ...s.ratingsDistribution.map(x=>'- '+x.stars+' ★: '+aliMarkdownCount(x.count)),''];
}
export const aliMarkdownProductsHeader=(count:number)=>['## Товары ('+count+')',''];
export function aliMarkdownProduct(p:AliProduct,rate:CustomsRate|null){
  return ['### '+aliMarkdownEscape(p.title),'- ID: '+p.id,'- SKU: '+aliMarkdownEscape(p.skuId),'- URL: '+p.url,
    '- Источник: '+(p.source==='product'?(completeAliProduct(p)?'карточка (полные основные данные)':'карточка (неполные данные)'):'выдача (неполные данные)')+'; '+p.capturedAt,
    '- **'+pricingText(productPricing(p,rate)).label+': '+pricingText(productPricing(p,rate)).amount+'** · '+pricingText(productPricing(p,rate)).payment+' · '+pricingText(productPricing(p,rate)).duty,
    '- Обычная цена: '+aliMarkdownRub(p.price),'- С купоном: '+aliMarkdownRub(p.couponPrice),'- Купон: '+aliMarkdownRub(p.couponAmount)+'; '+aliMarkdownEscape(p.couponTerms),
    '- Старая цена: '+aliMarkdownRub(p.originalPrice),'- Скидка: '+(p.discountPercent===null?'—':p.discountPercent+'%'),
    '- Акция: '+aliMarkdownEscape(p.promotionText)+'; остаток времени: '+aliMarkdownEscape(p.promoRemainingText)+'; остаток ('+aliMarkdownEscape(p.stockSource)+'): '+aliMarkdownEscape(p.stockCount),
    ...(p.coupons??[]).map(c=>'- Купон '+aliMarkdownRub(c.amount)+', минимум заказа: '+aliMarkdownRub(c.minimumOrder)+'; '+aliMarkdownEscape(c.terms)+'; '+aliMarkdownEscape(c.expiresText)),
    '- Таможенная пошлина (оценка AliExpress): '+aliMarkdownRub(p.customsPayment),
    '- Рейтинг: '+aliMarkdownEscape(p.rating),'- Купили: '+aliMarkdownCount(p.ordersCount,p.ordersApproximate),'- Отзывы: '+aliMarkdownCount(p.reviewCount,p.reviewCountApproximate),
    ...(p.ratingsDistribution??[]).map(x=>'- '+x.stars+' ★: '+aliMarkdownCount(x.count)),
    '- Магазин (ID): '+aliMarkdownEscape(p.storeId),'- Бренд: '+aliMarkdownEscape(p.brand),'- Категории: '+aliMarkdownEscape(p.breadcrumbs.join(' → ')),
    '','#### Доставка','',...(p.deliveries.length?p.deliveries.map(d=>'- '+aliMarkdownEscape(d.method)+'; '+aliMarkdownEscape(d.etaText)+'; '+aliMarkdownEscape(d.priceText)) : ['- Нет данных']),
    '','#### Выбранная комплектация','',...p.selectedOptions.map(x=>'- '+aliMarkdownEscape(x.name)+': '+aliMarkdownEscape(x.value)),
    '','#### Характеристики','',...p.characteristics.map(x=>'- '+aliMarkdownEscape(x.name)+': '+aliMarkdownEscape(x.value)),
    '','#### Описание','',p.description??'Нет данных','','---',''];
}
export function formatAli(products:AliProduct[],sellers:AliSeller[],format:AliFormat,collection?:AliCollectionSummary,rate:CustomsRate|null=null):string{
  if((format==='json'||format==='toon'))return formatJsonCollection(aliJsonSpec(products,sellers,collection,rate),format);
  return [...aliMarkdownHeader(sellers.length,collection),...sellers.flatMap(aliMarkdownSeller),...aliMarkdownProductsHeader(products.length),...products.flatMap(p=>aliMarkdownProduct(p,rate))].join('\n');
}
