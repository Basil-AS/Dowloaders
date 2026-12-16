import {sameJobRun,type JobLease} from './job-engine';
import { uaeListingMarket,uaeProductKey,type UaeMarketId,type UaeProduct } from './uae-marketplaces';

export interface UaeTask {url:string;key:string;title:string;state:'pending'|'done'|'failed';error?:string;discoveredAt:string;lease?:JobLease}
export type UaeCaptureMode='auto'|'manual';
export interface UaeSession {
  mode?:UaeCaptureMode;
  id:string;market:UaeMarketId;active:boolean;paused:boolean;startedAt:string;stoppedAt:string|null;sourceTabId:number;sourceUrl:string;
  /** Legacy recordings continue scanning until explicitly switched off. */
  listingEnabled?:boolean;
  products:UaeProduct[];tasks:UaeTask[];generation?:number;nextRequestAt:number;consecutiveFailures:number;lastError:string|null;
}
/** Keep the observed listing summaries even if the user discards work
 * that would have downloaded more details. Failed tasks remain inspectable. */
export function changeUaeListing(s:UaeSession, action:'on'|'off'|'clear'):UaeSession{
  return {
    ...s, listingEnabled:action==='on', generation:(s.generation??0)+1,
    tasks:action==='clear' ? s.tasks.filter(task=>task.state!=='pending') : s.tasks,
  };
}

/** Yandex card IDs and marketplace SKU are distinct; a redirected or
 * changed seller must not enrich a different observed offer. */
export function retailDetailMatches(session:UaeSession,key:string,product:UaeProduct):boolean{
  if(product.source!=='product'||uaeProductKey(product.url,session.market)!==key)return false;
  if(session.market==='lavka'){
    const listing=session.products.find(p=>uaeProductKey(p.url,session.market)===key);
    return !!listing&&(!listing.sku||!product.sku||listing.sku===product.sku);
  }
  if(session.market==='ggsel'||session.market==='plati'){
    const listing=session.products.find(p=>uaeProductKey(p.url,session.market)===key);
    return !!listing&&!!listing.sku&&listing.sku===product.sku&&(!listing.sellerId||listing.sellerId===product.sellerId)&&(!listing.sellerName||listing.sellerName===product.sellerName);
  }
  if(session.market!=='yandexmarket')return true;
  const listing=session.products.find(p=>uaeProductKey(p.url,session.market)===key);
  return !!listing&&!!listing.sku&&listing.sku===product.sku&&!!listing.marketSku&&listing.marketSku===product.marketSku&&!!listing.sellerId&&listing.sellerId===product.sellerId;
}
export function mergeUaeProducts(current:readonly UaeProduct[],incoming:readonly UaeProduct[]):UaeProduct[]{
  const map=new Map(current.map(p=>[uaeProductKey(p.url)??p.url,p]));
  for(const p of incoming){const key=uaeProductKey(p.url)??p.url,old=map.get(key);
    if(old&&p.parserVersion?.startsWith('lavka/')){
      if(old.sku&&p.sku&&old.sku!==p.sku)continue;
      if(old.source==='product'&&p.source==='listing')continue;
      map.set(key,{...p,sku:p.sku??old.sku,sourceUrl:old.sourceUrl??p.sourceUrl,listingPriceObservations:old.source==='listing'?old.priceObservations:old.listingPriceObservations});continue;
    }
    if(old&&p.parserVersion?.startsWith('digital/')){
      if(!p.sku||p.sku!==old.sku||(old.sellerId&&p.sellerId!==old.sellerId)||(old.sellerName&&p.sellerName!==old.sellerName))continue;
      if(old.source==='product'&&p.source==='listing')continue;
      map.set(key,{...p,sourceUrl:old.sourceUrl??p.sourceUrl,listingPriceObservations:old.source==='listing'?old.priceObservations:old.listingPriceObservations});continue;
    }
    if(old&&p.parserVersion?.startsWith('yandex/')){
      if(!p.sku||p.sku!==old.sku||!p.marketSku||p.marketSku!==old.marketSku||!p.sellerId||p.sellerId!==old.sellerId)continue;
      if(old.source==='product'&&p.source==='listing')continue;
      // Independent price observations; no null-to-stale-price fallback.
      map.set(key,{...p,sourceUrl:old.sourceUrl??p.sourceUrl,listingPriceObservations:old.source==='listing'?old.priceObservations:old.listingPriceObservations});continue;
    }
    map.set(key,old?{
    ...old,...p,sku:p.sku??old.sku,price:p.price??old.price,currency:p.currency??old.currency,
    originalPrice:p.originalPrice??old.originalPrice,availability:p.availability??old.availability,
    brand:p.brand??old.brand,description:p.description??old.description,image:p.image??old.image,
    images:[...new Set([...(p.images??[]),...(old.images??[]),...(p.image?[p.image]:[]),...(old.image?[old.image]:[])])],composition:p.composition??old.composition,
    ratingCount:p.ratingCount??old.ratingCount,priceRange:p.price!=null?p.priceRange:old.priceRange,priceBasis:p.price!=null?p.priceBasis:old.priceBasis,
    rating:p.rating??old.rating,reviewCount:p.reviewCount??old.reviewCount,
    specifications:{...old.specifications,...p.specifications},source:p.source==='product'?'product':old.source,
  }:p);}
  return [...map.values()];
}
export function mergeUaeCandidates(session:UaeSession,candidates:readonly UaeProduct[],sourceUrl:string,now=new Date(),maxPending=500):{session:UaeSession;accepted:string[]}{
  if(session.mode==='manual'||session.listingEnabled===false||uaeListingMarket(sourceUrl)!==session.market||new URL(sourceUrl).origin!==new URL(session.sourceUrl).origin)return {session,accepted:[]};
  const map=new Map(session.tasks.map(t=>[t.key,t])),accepted:string[]=[],acceptedSet=new Set<string>();
  const added:UaeProduct[]=[];
  let capacity=Math.max(0,maxPending-session.tasks.filter(t=>t.state==='pending').length);
  for(const candidate of candidates){
    if(candidate.source!=='listing')continue;
    const key=uaeProductKey(candidate.url,session.market);if(!key||!key.startsWith(new URL(sourceUrl).origin+'/'))continue;
    if(acceptedSet.has(key))continue;
    const previous=map.get(key);
    // Acknowledge terminal tasks too: a restarted watcher must advance past them.
    if(previous){accepted.push(key);acceptedSet.add(key);continue;}
    if(capacity<=0)continue;
    capacity--;map.set(key,{url:key,key,title:candidate.name,state:'pending',discoveredAt:now.toISOString()});
    accepted.push(key);acceptedSet.add(key);added.push({...candidate,url:key,sourceUrl:new URL(sourceUrl).origin+new URL(sourceUrl).pathname});
  }
  return {session:{...session,products:mergeUaeProducts(session.products,added),tasks:[...map.values()]},accepted};
}
export function completeUaeTask(session:UaeSession,url:string,product:UaeProduct):UaeSession{
  const key=uaeProductKey(url,session.market);if(!key||!retailDetailMatches(session,key,product))return session;
  return {...session,products:mergeUaeProducts(session.products,[product]),tasks:session.tasks.map(t=>t.key===key?{...t,state:'done',error:undefined,lease:undefined}:t),consecutiveFailures:0,lastError:null};
}

/** Source changes must not turn a same-origin queue into cross-origin requests. */
export function uaeSourceCompatible(session:UaeSession,url:string):boolean{
  if(uaeListingMarket(url)!==session.market&&!uaeProductKey(url,session.market))return false;
  try{return new URL(url).origin===new URL(session.sourceUrl).origin;}catch{return false;}
}
export function sameUaeGeneration(current:UaeSession|null,previous:UaeSession):current is UaeSession{
  return sameJobRun(current,previous)&&current.listingEnabled!==false&&current.sourceTabId===previous.sourceTabId;
}

/** Record only the exact Lavka product currently open in the watched tab. */
export function recordUaeVisit(session:UaeSession,product:UaeProduct,now=new Date()):UaeSession{
  if(session.market!=='lavka'||!session.active||session.paused||product.source!=='product')return session;
  const key=uaeProductKey(product.url,session.market);
  if(!key||!uaeSourceCompatible(session,key))return session;
  const old=session.products.find(p=>uaeProductKey(p.url,session.market)===key);
  if(old?.sku&&product.sku&&old.sku!==product.sku)return session;
  const tasks=session.tasks.some(t=>t.key===key)?
    session.tasks.map(t=>t.key===key?{...t,state:'done' as const,error:undefined,lease:undefined}:t):
    [...session.tasks,{key,url:key,title:product.name,state:'done' as const,discoveredAt:now.toISOString()}];
  return {...session,products:mergeUaeProducts(session.products,[product]),tasks,lastError:null,consecutiveFailures:0};
}
