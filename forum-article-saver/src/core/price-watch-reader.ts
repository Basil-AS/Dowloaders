import { inspectAliRequest,aliRequestMismatch,aliProductId } from './aliexpress';
import { parseOzonProduct } from './ozon';
import { parseWbProduct } from './wildberries';
import { watchTarget,type Product } from './price-watch';
import { bestPayment } from './price-total';

export const WATCH_ERRORS=['PERMISSION','NO_PRICE','IDENTITY_MISMATCH','SKU_MISMATCH','SKU_UNVERIFIED','REDIRECTED','VERIFICATION','HTTP 401','HTTP 403','HTTP 429','HTTP_ERROR','TAB_UNAVAILABLE','MESSAGING','OPEN_CARD_REQUIRED','CANCELLED','NETWORK_ERROR','UNAVAILABLE','TIMEOUT','PRICE_UNSTABLE','MARKETPLACE_COOLDOWN','STORAGE_ERROR'] as const;
export type WatchErrorCode=typeof WATCH_ERRORS[number];
export type WatchRead={product:Product;error?:never;blocked?:never}|{product?:never;error:WatchErrorCode;blocked?:boolean};
export const restricted=(error:unknown)=>error==='VERIFICATION'||error==='HTTP 401'||error==='HTTP 403'||error==='HTTP 429';
/** A default Ali SKU can resolve to a particular SKU. A requested explicit
 * variant, however, must match the verified product (not just the route). */
export function watchRouteMatches(expected:string,actual:string){
  const a=watchTarget(expected),b=watchTarget(actual);
  if(!a||!b||a.market!==b.market)return false;
  return a.market==='AliExpress'?!aliRequestMismatch(expected,actual):a.id===b.id;
}
export function watchProductMatches(expected:string,p:Product){
  const a=watchTarget(expected),b=watchTarget(p.url);
  if(!a||!b||a.market!==b.market)return false;
  if(a.market==='AliExpress'){
    if(!('skuId' in p)||p.source!=='product'||p.id!==aliProductId(expected))return false;
    const sku=new URL(expected).searchParams.get('sku_id');
    return !sku||p.skuId===sku&&b.id===a.id;
  }
  return a.id===b.id&&(!('source' in p)||p.source==='product');
}
export function hasWatchPrice(p:Product){
  return !!p.currency&&bestPayment({price:p.price,card:'cardPrice' in p?p.cardPrice:null,coupon:'couponPrice' in p?p.couponPrice:null,wallet:'walletPrice' in p?p.walletPrice:null}).amount!=null;
}
/** Browser navigation status is available on some engines. Otherwise accept
 * only explicit verification/error UI, not an arbitrary missing selector. */
export function readWatchDocument(doc:Document,expected:string,actual:string,status?:number):WatchRead{
  if(status===401||status===403||status===429)return {error:'HTTP '+status as WatchErrorCode,blocked:true};
  if(status!=null&&status>=400)return {error:'HTTP_ERROR'};
  const title=(doc.title??'').trim();
  const body=(doc.body?.textContent??'').trim();
  const productMarkup=!!doc.querySelector('.product-page,[data-widget="webPrice"],[data-widget="webProductHeading"],[class*="HazeProductPrice_"],script[type="application/ld+json"],#__AER_DATA__');
  const signal=title+' '+(!productMarkup&&body.length<1200?body:'');
  if(/^(?:HTTP\s*)?(?:401|403|429)\b/i.test(title)||/^(?:HTTP\s*)?(?:401|403|429)\b/i.test(body)&&!productMarkup&&body.length<1200){
    const code=(title.match(/^(?:HTTP\s*)?(401|403|429)\b/i)??body.match(/^(?:HTTP\s*)?(401|403|429)\b/i))?.[1];
    if(code)return {error:('HTTP '+code) as WatchErrorCode,blocked:true};
  }
  if(/captcha|access denied|too many requests|проверка безопасности|доступ ограничен|подтвердите, что вы не робот|verify you are human/i.test(signal)||
    !!doc.querySelector('iframe[src*="captcha"],form[action*="captcha"],[data-testid="captcha"]'))return {error:'VERIFICATION',blocked:true};
  const t=watchTarget(expected);
  if(!t||!watchRouteMatches(expected,actual))return {error:t?.market==='AliExpress'&&aliRequestMismatch(expected,actual)==='SKU_MISMATCH'?'SKU_MISMATCH':'IDENTITY_MISMATCH'};
  let p:Product|null|undefined;
  if(t.market==='AliExpress'){
    const result=inspectAliRequest(doc,expected,actual);
    if(result.blocked)return {error:'VERIFICATION',blocked:true};
    const code=result.diagnostic?.code;
    if(code==='IDENTITY_MISMATCH'||code==='SKU_MISMATCH'||code==='SKU_UNVERIFIED'||code==='REDIRECTED')return {error:code};
    p=result.capture?.products[0];
  }else if(t.market==='Ozon')p=parseOzonProduct(doc,new URL(actual));
  else p=parseWbProduct(doc,new URL(actual));
  if(!p||!hasWatchPrice(p))return {error:'NO_PRICE'};
  return watchProductMatches(expected,p)?{product:p}:{error:'IDENTITY_MISMATCH'};
}

/** Wait for the same monetary fields, not just for the first SSR price.
 * A late coupon/duty changes this fingerprint and restarts the settling period. */
export function watchPriceFingerprint(p:Product){
  return JSON.stringify([p.url,p.currency,p.price,p.originalPrice,
    'cardPrice' in p?p.cardPrice:null,'couponPrice' in p?p.couponPrice:null,'walletPrice' in p?p.walletPrice:null,
    p.customsPayment,'skuId' in p?p.skuId:'variantId' in p?p.variantId:null,'selectedOption' in p?p.selectedOption:null,'customsApproximate' in p?p.customsApproximate:null]);
}
