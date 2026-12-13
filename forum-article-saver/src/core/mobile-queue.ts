import { ozonSku } from './ozon';
import { safeOzonListingUrl,validListingPass } from './ozon-listing';
import { aliKind,aliPageKey } from './aliexpress';
import { wbKind,wbPageKey } from './wildberries';
export type QueueMode='guided'|'auto';
export type Market='Ozon'|'AliExpress'|'Wildberries';
export interface MobileCandidate{url:string;kind:'product'|'store';state?:'pending'|'done'|'failed';title?:string}
export const collectionMode=(android:boolean,mode:QueueMode|undefined):QueueMode=>android?(mode==='auto'?'auto':'guided'):'auto';
export function nextMobileCandidate(market:Market,tasks:readonly MobileCandidate[],current?:string):MobileCandidate|null{
  const key=(value:string)=>{
    if(market==='Ozon')return ozonSku(value)?'ozon:'+ozonSku(value):null;
    const k=market==='AliExpress'?aliKind(value):wbKind(value);
    return k==='product'||k==='store'?(market==='AliExpress'?aliPageKey(value):wbPageKey(value)):null;
  };
  const currentKey=current?key(current):null;
  for(const task of tasks){
    if(task.state==='done'||task.state==='failed')continue;
    const k=key(task.url);
    if(k&&k!==currentKey)return task;
  }
  return null;
}
export interface OzonMobileCandidate{sku:string;url:string;position:number;listingUrl?:string;passId?:string}
export function mergeMobileOzon(existing:readonly OzonMobileCandidate[],incoming:readonly OzonMobileCandidate[],recorded:readonly string[],limit=10000){
  const done=new Set(recorded),map=new Map(existing.filter(c=>!done.has(c.sku)).map(c=>[c.sku,c]));
  const acceptedSkus:string[]=[];
  for(const c of incoming){
    if(!c||typeof c.sku!=='string'||typeof c.url!=='string'||ozonSku(c.url)!==c.sku||!Number.isSafeInteger(c.position)||c.position<1||c.position>10000)continue;
    if(done.has(c.sku)||map.has(c.sku)){acceptedSkus.push(c.sku);continue;}
    if(map.size>=limit)break;
    const u=new URL(c.url);u.search='';u.hash='';
    const source=c.listingUrl?safeOzonListingUrl(c.listingUrl):null;
    map.set(c.sku,{sku:c.sku,url:u.href,position:c.position,...(validListingPass(c.passId)?{passId:c.passId}:{}),...(source&&new URL(source).origin===u.origin?{listingUrl:source}:{})});
    acceptedSkus.push(c.sku);
  }
  return {candidates:[...map.values()],acceptedSkus};
}
