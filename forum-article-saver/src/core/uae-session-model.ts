import { uaeListingMarket,uaeProductKey,type UaeMarketId,type UaeProduct } from './uae-marketplaces';

export interface UaeTask {url:string;key:string;title:string;state:'pending'|'done'|'failed';error?:string;discoveredAt:string}
export interface UaeSession {
  id:string;market:UaeMarketId;active:boolean;paused:boolean;startedAt:string;stoppedAt:string|null;sourceTabId:number;sourceUrl:string;
  products:UaeProduct[];tasks:UaeTask[];nextRequestAt:number;consecutiveFailures:number;lastError:string|null;
}
export function mergeUaeProducts(current:readonly UaeProduct[],incoming:readonly UaeProduct[]):UaeProduct[]{
  const map=new Map(current.map(p=>[uaeProductKey(p.url)??p.url,p]));
  for(const p of incoming){const key=uaeProductKey(p.url)??p.url,old=map.get(key);map.set(key,old?{
    ...old,...p,sku:p.sku??old.sku,price:p.price??old.price,currency:p.currency??old.currency,
    originalPrice:p.originalPrice??old.originalPrice,availability:p.availability??old.availability,
    brand:p.brand??old.brand,description:p.description??old.description,image:p.image??old.image,
    rating:p.rating??old.rating,reviewCount:p.reviewCount??old.reviewCount,
    specifications:{...old.specifications,...p.specifications},source:p.source==='product'?'product':old.source,
  }:p);}
  return [...map.values()];
}
export function mergeUaeCandidates(session:UaeSession,candidates:readonly UaeProduct[],sourceUrl:string,now=new Date()):{session:UaeSession;accepted:string[]}{
  if(uaeListingMarket(sourceUrl)!==session.market)return {session,accepted:[]};
  const map=new Map(session.tasks.map(t=>[t.key,t])),accepted:string[]=[],acceptedSet=new Set<string>();
  const added:UaeProduct[]=[];
  for(const candidate of candidates){
    if(candidate.source!=='listing')continue;
    const key=uaeProductKey(candidate.url,session.market);if(!key||!key.startsWith(new URL(sourceUrl).origin+'/'))continue;
    const previous=map.get(key);if(!previous){map.set(key,{url:key,key,title:candidate.name,state:'pending',discoveredAt:now.toISOString()});accepted.push(key);acceptedSet.add(key);added.push({...candidate,url:key,sourceUrl:new URL(sourceUrl).origin+new URL(sourceUrl).pathname});}
    else if(previous.state==='pending'&&!acceptedSet.has(key)){accepted.push(key);acceptedSet.add(key);}
  }
  return {session:{...session,products:mergeUaeProducts(session.products,added),tasks:[...map.values()]},accepted};
}
export function completeUaeTask(session:UaeSession,url:string,product:UaeProduct):UaeSession{
  const key=uaeProductKey(url,session.market);if(!key||product.source!=='product'||uaeProductKey(product.url,session.market)!==key)return session;
  return {...session,products:mergeUaeProducts(session.products,[product]),tasks:session.tasks.map(t=>t.key===key?{...t,state:'done',error:undefined}:t),consecutiveFailures:0,lastError:null};
}
