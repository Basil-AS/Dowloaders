import {ozonSku} from './ozon';
import {safeOzonListingUrl,ozonListingType,validListingPass,type OzonListingCandidate,type OzonListingType} from './ozon-listing';
export type OzonListingJob={sessionId:string;tabId:number;sku:string;url:string;listingType:OzonListingType;listingUrl:string;position:number;passId?:string};
export const listingJobKey=(job:OzonListingJob)=>job.sessionId+':'+job.sku;
export function admitOzonCandidates(input:{
  queue:readonly OzonListingJob[];recorded:ReadonlySet<string>;failed:ReadonlySet<string>;
  candidates:readonly OzonListingCandidate[];sessionId:string;tabId:number;source:string;limit:number;batch:number;
}):{queue:OzonListingJob[];acceptedSkus:string[];changed:boolean}{
  const {recorded,failed,sessionId,tabId,source}=input;
  const kind=ozonListingType(source),safe=safeOzonListingUrl(source);
  if(!kind||!safe)return {queue:[...input.queue],acceptedSkus:[],changed:false};
  const jobs=new Map(input.queue.map(job=>[job.sku,job])),accepted=new Set<string>();let changed=false;
  for(const candidate of input.candidates.slice(0,input.batch)){
    if(!candidate||typeof candidate.sku!=='string'||typeof candidate.url!=='string'||!Number.isSafeInteger(candidate.position)||candidate.position<1||candidate.position>10000)continue;
    let url:URL;try{url=new URL(candidate.url);}catch{continue;}
    if(ozonSku(url)!==candidate.sku||url.origin!==new URL(safe).origin||url.username||url.password||url.port)continue;
    url.search='';url.hash='';
    if(recorded.has(candidate.sku)||failed.has(candidate.sku)){accepted.add(candidate.sku);continue;}
    const previous=jobs.get(candidate.sku);
    if(previous){
      if(previous.tabId<0&&new URL(previous.listingUrl).origin===url.origin){jobs.set(candidate.sku,{...previous,tabId});changed=true;}
      accepted.add(candidate.sku);continue;
    }
    if(jobs.size>=input.limit)continue;
    jobs.set(candidate.sku,{sessionId,tabId,sku:candidate.sku,url:url.href,listingType:kind,listingUrl:safe,position:candidate.position,...(validListingPass(candidate.passId)?{passId:candidate.passId}:{})});accepted.add(candidate.sku);changed=true;
  }
  return {queue:[...jobs.values()],acceptedSkus:[...accepted],changed};
}
export function attachOzonSource(queue:readonly OzonListingJob[],source:string,tabId:number):OzonListingJob[]{
  const safe=safeOzonListingUrl(source);if(!safe)return [...queue];
  const origin=new URL(safe).origin;
  // The receiving listing tab is only the transport. Keep the original query,
  // position and URL of discovery when the user advances to another page.
  return queue.map(job=>job.tabId<0&&new URL(job.listingUrl).origin===origin?{...job,tabId}:job);
}
export function detachOzonSource(queue:readonly OzonListingJob[],tabId:number):OzonListingJob[]{
  return queue.map(job=>job.tabId===tabId?{...job,tabId:-1}:job);
}
