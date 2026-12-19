import {labelledComposition} from './commerce-quality';
import {lavkaListingProducts,lavkaProductPage} from './yandex-lavka';
import {digitalListingProducts,digitalProductPage} from './digital-market';
import {yandexListingProducts,yandexProductPage} from './yandex-market';
import {UAE_MARKETS,uaeMarketFromUrl as marketFromUrl,uaeProductKey,uaeListingMarket,type UaeMarketId} from './retail-routes';
export {UAE_MARKETS,uaeMarketFromUrl,uaeProductKey,uaeListingMarket,uaeCardIdentity,type UaeMarketId} from './retail-routes';
export interface RetailPriceObservation{kind:'displayed'|'base'|'pay'|'discount'|'old'|'structured_offer';amount:number;currency:string;source:'listing'|'product';evidence:string;observedAt:string}
export interface RetailDeliveryEstimate{type:string;dateFrom:string|null;dateTo:string|null}
export interface RetailDuration{min:number|null;max:number|null;unit:string|null}
export interface RetailShippingDetails{cost:number|null;currency:string|null;destinationCountry:string|null;handlingTime:RetailDuration|null;transitTime:RetailDuration|null}
export interface UaeProduct{
  sku:string|null; name:string; url:string; price:number|null; currency:string|null;
  originalPrice:number|null; availability:string|null; brand:string|null; description:string|null;
  image:string|null; images?:string[]; composition?:string|null; rating:number|null; reviewCount:number|null; ratingCount?:number|null;
  priceRange?:{low:number;high:number}|null;
  priceBasis?:'listed'|'range_minimum';
  specifications:Record<string,string>; source:'product'|'listing'; sourceUrl?:string;
  marketSku?:string|null; sellerId?:string|null; shopId?:string|null; sellerName?:string|null; sellerUrl?:string|null;
  sellerRating?:number|null; sellerRatingCountLabel?:string|null; sellerOrdersLabel?:string|null; sellerTenureLabel?:string|null; sellerSubscribersLabel?:string|null;
  displayedPrice?:number|null; displayedPriceLabel?:string|null; displayedPriceBasis?:'ya_pay'|'unknown'|'minimum'|'selected_option'; payPrice?:number|null; discountPrice?:number|null; basePrice?:number|null; structuredOfferPrice?:number|null;
  priceObservations?:RetailPriceObservation[]; listingPriceObservations?:RetailPriceObservation[];
  ratingScope?:'unknown';ratingScopeLabel?:string|null;purchasesCount?:number|null;purchasesLabel?:string|null;questionsCount?:number|null;stockCount?:number|null;crossBorder?:boolean|null;sponsored?:boolean|null;
  deliveries?:RetailDeliveryEstimate[];deliveryCosts?:{type:string;amount:number;currency:string}[];shippingDetails?:RetailShippingDetails;couponLabels?:string[];
  observedAt?:string;parserVersion?:string;fieldEvidence?:Record<string,string>;detailsStatus?:'unconfirmed';
  reviewCountLabel?:string|null;optionGroups?:{name:string|null;options:{label:string;selected:boolean}[]}[];
}
export interface UaePageCapture{
  market:UaeMarketId; shop:string; pageType:'product'|'listing'|'other'; sourceUrl:string;
  title:string; observedAt:string; products:UaeProduct[]; warnings:string[];
}
const clean=(v:unknown,max=5000):string|null=>typeof v==='string'&&v.trim()?v.replace(/\s+/g,' ').trim().slice(0,max):null;
const identifier=(v:unknown,max=150):string|null=>typeof v==='string'||typeof v==='number'?clean(String(v),max):null;
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const arr=(x:unknown):unknown[]=>Array.isArray(x)?x:[x];
const text=(root:ParentNode,selectors:string[])=>{for(const selector of selectors){const v=clean(root.querySelector(selector)?.textContent);if(v)return v;}return null;};
const numeric=(v:unknown):number|null=>{
  if(typeof v==='number'&&Number.isFinite(v)&&v>=0)return v;
  const raw=clean(v,100)?.match(/\d[\d\s.,]*/)?.[0].trim();if(!raw)return null;
  const comma=raw.lastIndexOf(','),dot=raw.lastIndexOf('.'),sep=Math.max(comma,dot),decimals=sep<0?0:raw.length-sep-1;
  const decimalSep=decimals>0&&decimals<=2?sep:-1;
  const whole=(decimalSep<0?raw:raw.slice(0,decimalSep)).replace(/\D/g,'');
  const fraction=decimalSep<0?'':raw.slice(decimalSep+1).replace(/\D/g,'');
  const n=Number(whole+(fraction?'.'+fraction:''));return Number.isFinite(n)&&n>=0?n:null;
};
function safeProductUrl(raw:unknown,base:URL,market:UaeMarketId):string|null{
  try{const u=new URL(String(raw??''),base);if(u.protocol!=='https:'||!UAE_MARKETS[market].hosts.includes(u.hostname as never)||u.username||u.password||u.port)return null;u.search='';u.hash='';
    if(market==='amazon'){const asin=u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/i)?.[1];if(asin)u.pathname=`/dp/${asin.toUpperCase()}/`;}
    return u.href;
  }catch{return null;}
}
function productNode(raw:unknown,base:URL,market:UaeMarketId,source:UaeProduct['source']):UaeProduct|null{
  const p=obj(raw),type=arr(p['@type']).map(String);
  if(!type.some(x=>x.toLowerCase()==='product'))return null;
  const name=clean(p.name);const url=safeProductUrl(p.url??p['@id'],base,market);
  if(!name||!url)return null;
  const offer=Array.isArray(p.offers)?obj(p.offers[0]):obj(p.offers);
  const aggregate=obj(p.aggregateRating),brand=obj(p.brand);
  const shipping=arr(offer.shippingDetails).map(obj).find(x=>Object.keys(x).length>0);
  const shippingRate=obj(shipping?.shippingRate),shippingDestination=obj(shipping?.shippingDestination);
  const duration=(value:unknown):RetailDuration|null=>{
    const time=obj(value),min=numeric(time.minValue),max=numeric(time.maxValue),unit=clean(time.unitCode??time.unitText,24);
    if(min===null&&max===null&&!unit)return null;
    return {min,max,unit};
  };
  const shippingCost=numeric(shippingRate.value),shippingCurrency=clean(shippingRate.currency??offer.priceCurrency,8);
  const destinationCountry=clean(typeof shipping?.shippingDestination==='string'?shipping.shippingDestination:shippingDestination.addressCountry,8);
  const handlingTime=duration(obj(shipping?.deliveryTime).handlingTime),transitTime=duration(obj(shipping?.deliveryTime).transitTime);
  const shippingDetails=shipping?{cost:shippingCost,currency:shippingCurrency,destinationCountry,handlingTime,transitTime}:undefined;
  const images=[...new Set(arr(p.image).map(v=>safeImage(typeof v==='string'?v:obj(v).contentUrl??obj(v).url,base,market)).filter((v):v is string=>!!v))];
  const low=numeric(offer.lowPrice),high=numeric(offer.highPrice);
  const priceRange=low!=null&&high!=null&&low<=high?{low,high}:null;
  const spec:Record<string,string>={};
  for(const rawProp of arr(p.additionalProperty)){const x=obj(rawProp),k=clean(x.name,100),v=clean(x.value,300);if(k&&v)spec[k]=v;}
  return {sku:identifier(p.sku??p.mpn??p.productID),name,url,price:numeric(offer.price??offer.lowPrice),currency:clean(offer.priceCurrency,8),originalPrice:null,priceRange,priceBasis:numeric(offer.price)!=null?'listed':priceRange?'range_minimum':undefined,availability:clean(offer.availability,100),brand:clean(brand.name??brand,150),description:clean(p.description),composition:clean(p.ingredients??p.composition,12000)??Object.entries(spec).find(([k])=>/^(состав|ингредиенты|composition|ingredients|inci)$/i.test(k))?.[1]??labelledComposition(clean(p.description)),image:images[0]??null,images,rating:numeric(aggregate.ratingValue),reviewCount:numeric(aggregate.reviewCount),ratingCount:numeric(aggregate.ratingCount),specifications:spec,source,...(shippingDetails?{shippingDetails,...(shippingCost!==null&&shippingCurrency?{deliveryCosts:[{type:'shipping',amount:shippingCost,currency:shippingCurrency}]}:{})}:{})};
}
function safeImage(raw:unknown,base:URL,market:UaeMarketId):string|null{
  if(typeof raw!=='string'||!raw.trim())return null;
  try{const u=new URL(raw,base);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;if(market==='ulybka'&&u.pathname==='/_next/image/'){const original=u.searchParams.get('url');if(original)return safeImage(original,base,market);}return u.origin+u.pathname;}catch{return null;}
}
function jsonProducts(doc:Document,base:URL,market:UaeMarketId):UaeProduct[]{
  const out:UaeProduct[]=[];
  const visit=(node:unknown)=>{if(Array.isArray(node)){for(const x of node)visit(x);return;}const o=obj(node);const product=productNode(o,base,market,'listing');if(product)out.push(product);if(o['@graph'])visit(o['@graph']);const items=obj(o.itemListElement);if(items.item)visit(items.item);for(const item of arr(o.itemListElement)){const x=obj(item);if(x.item)visit(x.item);}};
  for(const s of doc.querySelectorAll('script[type="application/ld+json"]')){try{visit(JSON.parse(s.textContent??''));}catch{/* Ignore malformed or non-product JSON-LD. */}}
  return out;
}
const VARIANT_FIELD=/\b(?:color|colour|size|memory|storage|capacity|model|variant)\b|цвет|размер|памят|объ[её]м|модел|комплект|вариант|диагонал/i;
/** Read only explicitly labelled, user-facing variant selectors on DNS and
 * Citilink. Generic tabs, finance controls and hidden form values are not
 * product variants and are intentionally excluded. */
function productOptionGroups(doc:Document,market:UaeMarketId):NonNullable<UaeProduct['optionGroups']>|undefined{
  if(market!=='dns'&&market!=='citilink')return undefined;
  const root=doc.querySelector('main')??doc,groups:NonNullable<UaeProduct['optionGroups']>=[];
  const labelFor=(el:Element)=>{
    const direct=clean(el.getAttribute('aria-label')??el.getAttribute('title'),100);
    if(direct)return direct;
    const id=el.getAttribute('id'),label=id?[...doc.querySelectorAll('label[for]')].find(item=>item.getAttribute('for')===id):null;
    if(label)return clean(label.textContent,100);
    const wrapper=el.closest('label');
    if(!wrapper)return null;
    const copy=wrapper.cloneNode(true) as HTMLLabelElement;
    copy.querySelectorAll('select,input').forEach(control=>control.remove());
    return clean(copy.textContent,100);
  };
  const add=(name:string|null,options:{label:string;selected:boolean}[])=>{
    if(!name||!VARIANT_FIELD.test(name)||options.length<2)return;
    const unique=[...new Map(options.filter(o=>o.label).map(o=>[o.label,o])).values()].slice(0,50);
    if(unique.length>=2)groups.push({name,options:unique});
  };
  for(const field of root.querySelectorAll('select,fieldset')){
    if(field.tagName==='SELECT'){
      const select=field as HTMLSelectElement;
      const name=labelFor(select)??clean(select.getAttribute('name')??select.getAttribute('id'),100);
      add(name,[...select.options].filter(option=>!option.disabled).map(option=>({label:clean(option.textContent,150)??'',selected:option.selected})));
    }else{
      const sets=new Map<string,HTMLInputElement[]>();
      for(const node of field.querySelectorAll('input[type="radio"]')){
        const input=node as HTMLInputElement;if(input.disabled)continue;
        const key=input.name||'__default';sets.set(key,[...(sets.get(key)??[]),input]);
      }
      const legend=clean(field.querySelector('legend')?.textContent,100);
      for(const [key,inputs] of sets){
        const name=sets.size===1?legend:clean(key,100);
        const options=inputs.map(input=>({label:clean(input.labels?.[0]?.textContent??(input.parentElement?.tagName==='LABEL'?input.parentElement.textContent:labelFor(input)),150)??'',selected:input.checked}));
        add(name,options);
      }
    }
  }
  return groups.length?groups:undefined;
}
function productPage(doc:Document,url:URL,market:UaeMarketId):UaeProduct|null{
  let structured:UaeProduct|null=null;
  const citilinkId=market==='citilink'?url.pathname.match(/-([a-z0-9]{6,12})\/?$/i)?.[1]??null:null;
  for(const s of doc.querySelectorAll('script[type="application/ld+json"]')){try{const found:UaeProduct[]=[];const visit=(x:unknown)=>{if(Array.isArray(x)){x.forEach(visit);return;}const o=obj(x),type=arr(o['@type']).map(String);const schemaId=identifier(o.sku??o.mpn??o.productID,150);const schemaUrl=o.url??o['@id']??(citilinkId&&type.some(v=>v.toLowerCase()==='product')&&schemaId===citilinkId?url.href:undefined);const p=productNode(schemaUrl===undefined?o:{...o,url:schemaUrl},url,market,'product');if(p)found.push(p);if(o['@graph'])visit(o['@graph']);};visit(JSON.parse(s.textContent??''));const match=found.find(p=>uaeProductKey(p.url,market)===uaeProductKey(url,market));if(match){structured=match;break;}}catch{/* Keep trying the page's product metadata. */}}
  const name=text(doc,['meta[property="og:title"]','h1','[itemprop="name"]'])??structured?.name;if(!name)return null;
  const sku=identifier(doc.querySelector('[itemprop="sku"]')?.getAttribute('content')??doc.querySelector('meta[property="product:retailer_item_id"]')?.getAttribute('content'),150);
  const meta=(selector:string)=>doc.querySelector(selector)?.getAttribute('content')??null;
  const actualSku=sku??identifier(meta('meta[property="product:id"]')??meta('meta[property="product:mpn"]')??meta('meta[property="product:retailer_part_no"]'),150)??(market==='ulybka'?identifier(url.pathname.match(/\/([^/]+)\/$/)?.[1]):market==='citilink'?citilinkId:null);
  const pageText=clean(doc.querySelector('main')?.textContent??doc.body?.textContent,20000)??'';
  const visiblePrice=pageText.match(/[\d][\d\s\u00a0.,]*\s*(?:₽|руб(?:\.|лей|ля|лями)?)/i)?.[0];
  const citilinkCurrentPrices=market==='citilink'?[...doc.querySelectorAll('main [data-meta-price]')].filter(node=>!node.closest('[data-meta-product-id]')&&node.getAttribute('data-meta-is-total')==='notTotal'):[];
  const citilinkCurrentPrice=citilinkCurrentPrices.length===1?numeric(citilinkCurrentPrices[0]?.getAttribute('data-meta-price')):null;
  const itempropPrice=numeric(doc.querySelector('[itemprop="price"]')?.getAttribute('content'));
  const metaPrice=numeric(meta('meta[property="product:price:amount"]'));
  const visibleProductPrice=numeric(text(doc,['[itemprop="price"]','[data-testid*="price"]','[class*="price"]'])??visiblePrice);
  const price=market==='citilink'
    ?citilinkCurrentPrice??itempropPrice??metaPrice
    :itempropPrice??metaPrice??visibleProductPrice;
  if(price===null&&!actualSku&&!structured)return null;
  const canonical=safeProductUrl(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')??url.href,url,market);if(!canonical||uaeProductKey(canonical,market)!==uaeProductKey(url,market))return null;
  if(structured?.sku&&actualSku&&structured.sku!==actualSku)return null;
  const props:Record<string,string>={};for(const row of doc.querySelectorAll('[itemprop="additionalProperty"], [class*="specification"] tr, [class*="Specification"] tr')){const k=clean(row.querySelector('th,dt,[class*="name"]')?.textContent,100),v=clean(row.querySelector('td,dd,[class*="value"]')?.textContent,300);if(k&&v)props[k]=v;}
  const originalPrice=numeric(meta('meta[property="product:original_price:amount"]'))??numeric(meta('meta[property="product:price:original_price:amount"]'))??numeric(meta('meta[property="product:price:original_amount"]'));
  const currency=(UAE_MARKETS[market] as {currency?:string}).currency??'AED';
  const dom:UaeProduct={sku:actualSku,name,url:canonical,price,currency:clean(doc.querySelector('[itemprop="priceCurrency"]')?.getAttribute('content')??meta('meta[property="product:price:currency"]')??currency,8),originalPrice:originalPrice!=null&&price!=null&&originalPrice>price?originalPrice:null,availability:clean(doc.querySelector('[itemprop="availability"]')?.getAttribute('href')??meta('meta[property="product:availability"]')??text(doc,['[class*="stock"]','[class*="availability"]']),100),brand:clean(doc.querySelector('[itemprop="brand"]')?.textContent??meta('meta[property="product:brand"]'),150),description:clean(doc.querySelector('[itemprop="description"]')?.textContent??meta('meta[property="product:description"]')??meta('meta[name="description"]')),image:safeImage(meta('meta[property="product:image"]')??meta('meta[property="og:image"]'),url,market),rating:numeric(doc.querySelector('[itemprop="ratingValue"]')?.getAttribute('content')),reviewCount:numeric(doc.querySelector('[itemprop="reviewCount"]')?.getAttribute('content')),specifications:props,source:'product'};
  const domPriceEvidence=market==='citilink'&&citilinkCurrentPrice!=null?'dom:citilink-current-price':itempropPrice!=null?'microdata:price':metaPrice!=null?'meta:product-price':visibleProductPrice!=null?'dom:visible-price':null;
  dom.fieldEvidence={...(domPriceEvidence?{price:domPriceEvidence}:{})};
  dom.optionGroups=productOptionGroups(doc,market);
  if(dom.optionGroups?.length)dom.fieldEvidence={...dom.fieldEvidence,optionGroups:'dom:labelled-variant-control'};
  dom.composition=Object.entries(props).find(([k])=>/^(состав|ингредиенты|composition|ingredients|inci)$/i.test(k))?.[1]??labelledComposition(dom.description);
  dom.images=dom.image?[dom.image]:[];
  if(!structured)return dom;
  const selectedPrice=market==='citilink'?dom.price??structured.price:structured.price??dom.price;
  const selectedPriceEvidence=selectedPrice==null?undefined:market==='citilink'&&dom.price!=null?dom.fieldEvidence?.price:structured.price!=null?'jsonld:offer-price':dom.fieldEvidence?.price;
  return {...dom,...structured,sku:structured.sku??dom.sku,price:selectedPrice,currency:structured.currency??dom.currency,
    originalPrice:dom.originalPrice,priceBasis:structured.price!=null?structured.priceBasis:undefined,brand:structured.brand??dom.brand,availability:structured.availability??dom.availability,
    description:structured.description??dom.description,composition:structured.composition??dom.composition,
    image:structured.image??dom.image,images:[...new Set([...(structured.images??[]),...(dom.images??[])])],
    rating:structured.rating??dom.rating,reviewCount:structured.reviewCount??dom.reviewCount,specifications:{...dom.specifications,...structured.specifications},fieldEvidence:{...structured.fieldEvidence,...dom.fieldEvidence,...(selectedPriceEvidence?{price:selectedPriceEvidence}:{})}};
}
/** Amazon renders the same price twice for accessibility. Read only one
 * representation and keep whole + fraction within the same offer. */
function amazonPrice(root:ParentNode,selectors:string[]){
  const latin=(s:string)=>s.replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632)).replace(/٬/g,',').replace(/٫/g,'.').replace(/[\u200e\u200f\u061c]/g,'');
  for(const selector of selectors){
    const block=root.querySelector(selector);
    if(!block)continue;
    const offer=block.querySelector('.a-price:not(.a-text-price):not([data-a-strike="true"])');
    if(!offer&&block.querySelector('.a-price'))continue;
    const price=offer??block;
    const visible=text(price,['.a-offscreen']);
    const whole=text(price,['.a-price-whole']),fraction=text(price,['.a-price-fraction']);
    const raw=visible??(whole?whole.replace(/[.,٫]\s*$/,'')+(fraction?'.'+fraction:''):selector.startsWith('#price')?clean(block.textContent,100):null);
    if(!raw)continue;
    const amount=numeric(latin(raw));
    if(amount==null)continue;
    const symbol=latin(visible??text(price,['.a-price-symbol'])??raw).toUpperCase();
    const code=symbol.match(/(?:^|[^A-Z])([A-Z]{3})(?:[^A-Z]|$)/)?.[1]??(/د\.?\s*إ/.test(symbol)?'AED':symbol.includes('€')?'EUR':symbol.includes('£')?'GBP':symbol.includes('US$')?'USD':null);
    return {amount,code};
  }
  return null;
}
function amazonProductPage(doc:Document,url:URL):UaeProduct|null{
  const market:UaeMarketId='amazon',asin=url.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/i)?.[1]?.toUpperCase();
  if(!asin)return null;
  const expected=safeProductUrl(url.href,url,market);
  let structured:UaeProduct|null=null;
  for(const script of doc.querySelectorAll('script[type="application/ld+json"]')){
    try{
      const visit=(node:unknown):UaeProduct|null=>{
        if(Array.isArray(node)){for(const item of node){const found=visit(item);if(found)return found;}return null;}
        const record=obj(node),product=productNode(record,url,market,'product');
        if(product&&product.url===expected&&product.url.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/i)?.[1]?.toUpperCase()===asin)return {...product,sku:asin};
        if(record['@graph'])return visit(record['@graph']);
        return null;
      };
      const found=visit(JSON.parse(script.textContent??''));if(found){structured=found;break;}
    }catch{/* Fall back to the rendered Amazon product fields. */}
  }
  const meta=(selector:string)=>doc.querySelector<HTMLMetaElement>(selector)?.content??null;
  const name=text(doc,['#productTitle','h1'])??structured?.name??clean(meta('meta[property="og:title"]'));
  if(!name)return null;
  const rendered=amazonPrice(doc,['#corePriceDisplay_desktop_feature_div','#corePrice_feature_div','#apex_desktop','#apex_offerDisplay_desktop','#apex_desktop_newAccordionRow','#apex_mobile','#price_inside_buybox','#priceblock_ourprice','#priceblock_dealprice']);
  const metaAmount=numeric(meta('meta[property="og:price:amount"],meta[property="product:price:amount"],meta[itemprop="price"]'));
  const metaCode=clean(meta('meta[property="og:price:currency"],meta[property="product:price:currency"],meta[itemprop="priceCurrency"]'),8)?.toUpperCase();
  const price=rendered?.amount??structured?.price??metaAmount;
  const currency=rendered?.code??(!rendered?structured?.currency?.toUpperCase():null)??metaCode??'AED';
  const oldPrice=numeric(text(doc,['.basisPrice .a-offscreen','#listPrice','#priceblock_listprice']));
  const description=clean(doc.querySelector('#productDescription')?.textContent??text(doc,['#feature-bullets','#productOverview_feature_div'])??meta('meta[name="description"]'));
  const image=doc.querySelector<HTMLImageElement>('#landingImage, #imgTagWrapperId img')?.getAttribute('data-old-hires')??doc.querySelector<HTMLImageElement>('#landingImage, #imgTagWrapperId img')?.src??meta('meta[property="og:image"]');
  const canonical=safeProductUrl(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')??url.href,url,market);if(!canonical)return null;
  const specs:Record<string,string>={};
  for(const row of doc.querySelectorAll('#productDetails_techSpec_section_1 tr,#productDetails_detailBullets_sections1 tr,#detailBullets_feature_div li')){
    const key=clean(row.querySelector('th')?.textContent??row.querySelector('.a-text-bold')?.textContent,100);
    const value=clean(row.querySelector('td')?.textContent??row.textContent?.replace(row.querySelector('.a-text-bold')?.textContent??'',''),300);
    if(key&&value)specs[key]=value;
  }
  const rating=numeric(doc.querySelector('#acrPopover')?.getAttribute('title')??doc.querySelector('[data-hook="rating-out-of-text"]')?.textContent);
  const reviewCount=numeric(doc.querySelector('#acrCustomerReviewText')?.textContent);
  const availability=clean(text(doc,['#availability span','[data-feature-name="availability"]']),100);
  const brand=clean(text(doc,['#bylineInfo'])?.replace(/^Visit the | Brand: | Store$/gi,'').trim(),150);
  const previous=oldPrice!=null&&price!=null&&oldPrice>price?oldPrice:null;
  const photo=safeImage(image,url,market)??structured?.image??null;
  return {...structured,sku:asin,name,url:canonical,price,currency,originalPrice:previous,
    priceBasis:rendered?'listed':structured?.priceBasis,priceRange:rendered?null:structured?.priceRange,
    availability:availability??structured?.availability??null,brand:brand??structured?.brand??null,
    description:description??structured?.description??null,image:photo,
    images:[...new Set([...(photo?[photo]:[]),...(structured?.images??[])])],
    rating:rating??structured?.rating??null,reviewCount:reviewCount??structured?.reviewCount??null,
    specifications:{...structured?.specifications,...specs},source:'product'};
}
function listingProducts(doc:Document,url:URL,market:UaeMarketId):UaeProduct[]{
  if(market==='lavka')return lavkaListingProducts(doc,url);
  if(market==='yandexmarket')return yandexListingProducts(doc,url);
  if(market==='ggsel'||market==='plati')return digitalListingProducts(doc,url,market);
  const config=UAE_MARKETS[market],main=doc.querySelector('main')??doc.body,out:UaeProduct[]=[];
  if(market==='amazon'){
    for(const card of main.querySelectorAll(config.cards.join(','))){
      if(card.closest('[class*="recommend" i],[data-testid*="recommend" i],[aria-label*="recommend" i]'))continue;
      const asin=clean(card.getAttribute('data-asin'),20)?.toUpperCase();if(!asin||! /^[A-Z0-9]{10}$/.test(asin))continue;
      const anchor=[...card.querySelectorAll('h2 a[href],a.a-link-normal[href]')].find(a=>{try{return config.url.test(new URL(a.getAttribute('href')??'',url).pathname);}catch{return false;}});
      const productUrl=safeProductUrl(anchor?.getAttribute('href')??`/dp/${asin}`,url,market);if(!productUrl)continue;
      const name=text(card,['h2 a span','h2','.a-size-base-plus.a-color-base.a-text-normal','.a-size-medium.a-color-base.a-text-normal'])??clean(anchor?.getAttribute('aria-label'));if(!name)continue;
      const offer=amazonPrice(card,['.a-price:not(.a-text-price):not([data-a-strike="true"])']);
      const image=card.querySelector<HTMLImageElement>('img.s-image')?.getAttribute('src');
      out.push({sku:asin,name,url:productUrl,price:offer?.amount??null,currency:offer?.code??'AED',originalPrice:null,availability:null,brand:null,description:null,image:safeImage(image,url,market),rating:numeric(text(card,['.a-icon-alt'])),reviewCount:numeric(text(card,['.a-size-base.s-underline-text'])),specifications:{},source:'listing'});
    }
    return out;
  }
  for(const selector of config.cards){for(const card of main.querySelectorAll(selector)){
    if(card.closest('[class*="recommend" i],[class*="synerise-slide" i],[data-testid*="recommend" i],[aria-label*="recommend" i],[class*="ProductCardRecommendations" i],[data-qa="promo-listing-carousel"]'))continue;
    const anchor=[...card.querySelectorAll('a[href]')].find(a=>{try{return config.url.test(new URL(a.getAttribute('href')??'',url).pathname);}catch{return false;}});if(!anchor)continue;const productUrl=safeProductUrl(anchor.getAttribute('href'),url,market);if(!productUrl)continue;
    const imageEl=card.querySelector('img'),name=text(card,['[itemprop="name"]','[data-testid*="title"]','.js-datalayer-catalog-list-name','h2','h3','.product-card__title','.ProductCard__name','.ProductCard__title','[class*="title"]','[class*="name"]'])??clean(anchor.getAttribute('title'))??clean(imageEl?.getAttribute('alt'))??clean(anchor.getAttribute('aria-label'));if(!name)continue;
    const marketPriceSelectors:Partial<Record<UaeMarketId,string[]>>={citilink:['[data-meta-name="Snippet__price"]','[data-meta-price]'],dns:['.product-buy__price','.catalog-product__price']};
    const priceRaw=card.querySelector('[itemprop="price"]')?.getAttribute('content')??text(card,marketPriceSelectors[market]??['[data-testid*="price"]','.ProductCard__price','.product-card__price-value','[class*="product-card__price"]','[class*="ProductCard__price"]','[class*="price"]'])??clean(card.textContent,3000)?.match(/[\d][\d\s\u00a0.,]*\s*(?:₽|руб(?:\.|лей|ля|лями)?)/i)?.[0]??null;
    const providerSku=market==='dns'?card.getAttribute('data-code'):market==='citilink'?card.getAttribute('data-meta-product-id'):null;
    const sku=identifier(providerSku??card.getAttribute('data-product-id')??card.getAttribute('data-sku')??card.getAttribute('data-id')??card.id.match(/product_card_(.+)/)?.[1],150)??(market==='perekrestok'?productUrl.match(/--(\d+)(?:\/|$)/)?.[1]:market==='vkusvill'?productUrl.match(/-(\d+)\/$/)?.[1]:market==='ulybka'?productUrl.match(/\/([^/]+)\/$/)?.[1]:null)??null;
    const image=imageEl?.getAttribute('src')??imageEl?.getAttribute('data-src')??imageEl?.getAttribute('srcset')?.split(',')[0]?.trim().split(/\s+/)[0];
    const currency=(UAE_MARKETS[market] as {currency?:string}).currency??'AED';
    out.push({sku,name,url:productUrl,price:numeric(priceRaw),currency,originalPrice:null,availability:clean(text(card,['.product-card__balance-badge','[class*="availability"]']),100),brand:null,description:null,image:safeImage(image,url,market),rating:numeric(text(card,['.product-card__rating','[class*="rating"]'])),reviewCount:null,specifications:{},source:'listing'});
  }}
  return out;
}
/** Candidates only come from the provider's explicit card selectors inside its main result region. */
export function scanUaeListing(doc:Document,value:string|URL,seen:ReadonlySet<string>=new Set(),limit=200):UaeProduct[]{
  const url=new URL(String(value)),market=uaeListingMarket(url);if(!market)return [];
  const found=new Set<string>();return listingProducts(doc,url,market).filter(p=>{const key=uaeProductKey(p.url,market)??p.url;if(seen.has(key)||found.has(key))return false;found.add(key);return true;}).slice(0,Math.max(0,Math.min(10000,limit)));
}
function amazonListing(doc:Document,url:URL):UaeProduct[]{
  const rows=listingProducts(doc,url,'amazon');
  const rendered=new Map(rows.map(p=>[p.url,p] as const));
  for(const p of jsonProducts(doc,url,'amazon')){
    const match=rendered.get(p.url);
    if(!match)rows.push({...p,currency:p.currency??'AED'});
    else if(match.price==null&&p.price!=null){
      match.price=p.price;
      match.currency=p.currency??'AED';
      match.priceBasis=p.priceBasis;
      match.priceRange=p.priceRange;
    }
  }
  return rows;
}
export function readUaePage(doc:Document,value:string|URL):UaePageCapture|null{
  const url=new URL(String(value)),market=marketFromUrl(url);if(!market)return null;
  const isProduct=!!uaeProductKey(url,market),isListing=uaeListingMarket(url)===market;
  const parsed=isProduct?(market==='lavka'?lavkaProductPage(doc,url):market==='yandexmarket'?yandexProductPage(doc,url):market==='ggsel'||market==='plati'?digitalProductPage(doc,url,market):market==='amazon'?amazonProductPage(doc,url):productPage(doc,url,market)):null;
  const detail=parsed&&uaeProductKey(parsed.url,market)===uaeProductKey(url,market)?parsed:null;
  const listing=isListing?(market==='lavka'||market==='yandexmarket'||market==='ggsel'||market==='plati'?listingProducts(doc,url,market):market==='amazon'?amazonListing(doc,url):[...jsonProducts(doc,url,market),...listingProducts(doc,url,market)]):[],seen=new Set<string>();
  const products=detail?[detail]:listing.filter(p=>{const key=uaeProductKey(p.url,market);if(!key||seen.has(key))return false;seen.add(key);return true;});
  const pageType:UaePageCapture['pageType']=detail?'product':isListing?'listing':'other';
  return {market,shop:UAE_MARKETS[market].label,pageType,sourceUrl:url.origin+url.pathname,title:clean(doc.title,300)??UAE_MARKETS[market].label,observedAt:new Date().toISOString(),products,warnings:pageType==='listing'&&products.length===0?['No product cards were recognized in the currently rendered page.']:(market==='lavka'||market==='yandexmarket'||market==='ggsel'||market==='plati')&&detail?['Полнота характеристик и состава не подтверждена; выгружаются только доступные данные выбранной карточки. / Detail coverage unconfirmed; only observed fields are exported.']:[]};
}
