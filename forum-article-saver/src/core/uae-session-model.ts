import {sameJobRun,type JobLease} from './job-engine';
import { uaeListingMarket,uaeProductKey,uaeCardIdentity,type UaeMarketId,type UaeProduct } from './uae-marketplaces';

export interface UaeTask {url:string;key:string;title:string;state:'pending'|'done'|'failed';error?:string;discoveredAt:string;lease?:JobLease}
export type UaeCaptureMode='auto'|'manual';
export interface UaeSession {
  mode?:UaeCaptureMode;
  recoveryStopped?:boolean;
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
  const identity=uaeCardIdentity(key,session.market);
  if(!identity||product.source!=='product'||uaeCardIdentity(product.url,session.market)!==identity)return false;
  if(session.market==='lavka'){
    const listing=session.products.find(p=>uaeCardIdentity(p.url,session.market)===identity);
    return !!listing&&(!listing.sku||!product.sku||listing.sku===product.sku);
  }
  if(session.market==='ggsel'||session.market==='plati'){
    const listing=session.products.find(p=>uaeProductKey(p.url,session.market)===key);
    return !!listing&&!!listing.sku&&listing.sku===product.sku&&(!listing.sellerId||listing.sellerId===product.sellerId)&&(!listing.sellerName||listing.sellerName===product.sellerName);
  }
  if(session.market!=='yandexmarket')return true;
  const listing=session.products.find(p=>uaeProductKey(p.url,session.market)===key);
  return !!listing&&!!listing.sku&&listing.sku===product.sku&&(!listing.marketSku||listing.marketSku===product.marketSku)&&(!listing.sellerId||listing.sellerId===product.sellerId);
}
export function mergeUaeProducts(current:readonly UaeProduct[],incoming:readonly UaeProduct[]):UaeProduct[]{
  const map=new Map<string|symbol,UaeProduct>();
  for(const p of [...current,...incoming]){const key=uaeCardIdentity(p.url)??Symbol(),old=map.get(key);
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
      if(!p.sku||p.sku!==old.sku||(old.marketSku&&p.marketSku!==old.marketSku)||(old.sellerId&&p.sellerId!==old.sellerId))continue;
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
const taskIdentity=(t:UaeTask)=>uaeCardIdentity(t.url)??t.key;
function retailTaskMap(tasks:readonly UaeTask[]){
  const map=new Map<string,UaeTask>(),priority=(t:UaeTask)=>t.state==='done'?2:t.state==='failed'?1:0;
  for(const t of tasks){const key=taskIdentity(t),old=map.get(key);if(!old||priority(t)>priority(old))map.set(key,t);}
  return map;
}
export function normalizeUaeSession(s:UaeSession):UaeSession{
  const products=mergeUaeProducts(s.products,[]),map=retailTaskMap(s.tasks);
  const detailed=new Set(products.filter(p=>p.source==='product').map(p=>uaeCardIdentity(p.url,s.market)).filter(Boolean));
  const tasks=[...map.values()].map(t=>t.state==='pending'&&detailed.has(uaeCardIdentity(t.url,s.market))?{...t,state:'done' as const,error:undefined}:t);
  if(products.length===s.products.length&&tasks.length===s.tasks.length&&tasks.every((t,i)=>t===s.tasks[i]))return s;
  return {...s,products,tasks};
}
export function mergeUaeCandidates(session:UaeSession,candidates:readonly UaeProduct[],sourceUrl:string,now=new Date(),maxPending=500):{session:UaeSession;accepted:string[]}{
  if(session.mode==='manual'||session.listingEnabled===false||uaeListingMarket(sourceUrl)!==session.market||new URL(sourceUrl).origin!==new URL(session.sourceUrl).origin)return {session,accepted:[]};
  session=normalizeUaeSession(session);
  const map=retailTaskMap(session.tasks),accepted:string[]=[],acceptedSet=new Set<string>();
  const saved=new Map(session.products.map(p=>[uaeCardIdentity(p.url,session.market),p]));
  const added:UaeProduct[]=[];
  let capacity=Math.max(0,maxPending-session.tasks.filter(t=>t.state==='pending').length);
  for(const candidate of candidates){
    if(candidate.source!=='listing')continue;
    const key=uaeProductKey(candidate.url,session.market);if(!key||!key.startsWith(new URL(sourceUrl).origin+'/'))continue;
    if(acceptedSet.has(key))continue;
    const identity=uaeCardIdentity(key,session.market)!;
    const previous=map.get(identity);
    // Acknowledge terminal tasks too: a restarted watcher must advance past them.
    if(previous){accepted.push(key);acceptedSet.add(key);continue;}
    const alreadySaved=saved.get(identity)?.source==='product';
    if(!alreadySaved&&capacity<=0)continue;
    if(!alreadySaved)capacity--;
    map.set(identity,{url:key,key,title:candidate.name,state:alreadySaved?'done':'pending',discoveredAt:now.toISOString()});
    accepted.push(key);acceptedSet.add(key);if(!alreadySaved)added.push({...candidate,url:key,sourceUrl:new URL(sourceUrl).origin+new URL(sourceUrl).pathname});
  }
  return {session:map.size===session.tasks.length?session:{...session,products:mergeUaeProducts(session.products,added),tasks:[...map.values()]},accepted};
}
export function completeUaeTask(session:UaeSession,url:string,product:UaeProduct):UaeSession{
  const key=uaeProductKey(url,session.market);if(!key||!retailDetailMatches(session,key,product))return session;
  return {...session,products:mergeUaeProducts(session.products,[product]),tasks:session.tasks.map(t=>taskIdentity(t)===uaeCardIdentity(key,session.market)?{...t,state:'done',error:undefined,lease:undefined}:t),consecutiveFailures:0,lastError:null};
}
export function recordUaeVisit(session:UaeSession,product:UaeProduct,now=new Date()):UaeSession{
  if(session.market!=='lavka'||!session.active||session.paused||product.source!=='product')return session;
  const key=uaeProductKey(product.url,session.market);if(!key||!uaeSourceCompatible(session,key))return session;
  const identity=uaeCardIdentity(key,session.market)!;
  const old=session.products.find(p=>uaeCardIdentity(p.url,session.market)===identity);
  if(old?.sku&&product.sku&&old.sku!==product.sku)return session;
  const tasks=session.tasks.some(t=>taskIdentity(t)===identity)?session.tasks.map(t=>taskIdentity(t)===identity?{...t,state:'done' as const,error:undefined}:t):[...session.tasks,{key,url:key,title:product.name,state:'done' as const,discoveredAt:now.toISOString()}];
  return {...session,products:mergeUaeProducts(session.products,[product]),tasks,lastError:null,consecutiveFailures:0};
}

/** Source changes must not turn a same-origin queue into cross-origin requests. */
export function uaeSourceCompatible(session:UaeSession,url:string):boolean{
  if(uaeListingMarket(url)!==session.market&&!uaeProductKey(url,session.market))return false;
  try{return new URL(url).origin===new URL(session.sourceUrl).origin;}catch{return false;}
}
export function sameUaeGeneration(current:UaeSession|null,previous:UaeSession):current is UaeSession{
  return sameJobRun(current,previous)&&current.listingEnabled!==false&&current.sourceTabId===previous.sourceTabId;
}
