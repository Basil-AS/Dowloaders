import {claimableLease,issueJobLease,ownsJobLease,type JobLease} from './job-engine';
import {ozonSku,type OzonProduct} from './ozon';
import {safeOzonListingUrl,ozonListingType,isEligibleOzonListingPath,validListingPass,type OzonListingCandidate,type OzonListingType} from './ozon-listing';
export type OzonListingJob={sessionId:string;tabId:number;sku:string;url:string;listingType:OzonListingType;listingUrl:string;position:number;passId?:string;renderDetails?:boolean;lease?:JobLease};
export const listingJobKey=(job:OzonListingJob)=>job.sessionId+':'+job.sku;
/** The transport tab may change after a request has completed. Its result
 * still belongs to the same admitted job, not to the current catalog. */
export const sameOzonListingJob=(a:OzonListingJob,b:OzonListingJob)=>a.sessionId===b.sessionId&&a.sku===b.sku&&a.url===b.url&&a.listingUrl===b.listingUrl&&!!a.renderDetails===!!b.renderDetails;
export function admitOzonCandidates(input:{
  queue:OzonListingJob[];recorded:ReadonlySet<string>;failed:ReadonlySet<string>;
  candidates:readonly OzonListingCandidate[];sessionId:string;tabId:number;source:string;limit:number;batch:number;
}):{queue:OzonListingJob[];acceptedSkus:string[];changed:boolean}{
  const {recorded,failed,sessionId,tabId,source}=input;
  const kind=ozonListingType(source)??(isEligibleOzonListingPath(source)?'category':null),safe=safeOzonListingUrl(source,true);
  if(!kind||!safe)return {queue:[...input.queue],acceptedSkus:[],changed:false};
  const jobs=new Map<string,OzonListingJob>(),accepted=new Set<string>();
  for(const job of input.queue){
    if(job.sessionId!==sessionId||recorded.has(job.sku)&&!job.renderDetails)continue;
    const old=jobs.get(job.sku);
    if(!old||job.renderDetails&&!old.renderDetails)jobs.set(job.sku,job);
  }
  let changed=jobs.size!==input.queue.length;
  for(const candidate of input.candidates.slice(0,input.batch)){
    if(!candidate||typeof candidate.sku!=='string'||typeof candidate.url!=='string'||!Number.isSafeInteger(candidate.position)||candidate.position<1||candidate.position>10000)continue;
    let url:URL;try{url=new URL(candidate.url);}catch{continue;}
    if(candidate.url.length>2048||ozonSku(url)!==candidate.sku||url.origin!==new URL(safe).origin||url.username||url.password||url.port)continue;
    url.search='';url.hash='';
    if(recorded.has(candidate.sku)||failed.has(candidate.sku)){accepted.add(candidate.sku);continue;}
    const previous=jobs.get(candidate.sku);
    if(previous){
      if(previous.tabId<0&&tabId>=0&&new URL(previous.listingUrl).origin===url.origin){jobs.set(candidate.sku,{...previous,tabId});changed=true;}
      accepted.add(candidate.sku);continue;
    }
    if(jobs.size>=input.limit)continue;
    jobs.set(candidate.sku,{sessionId,tabId,sku:candidate.sku,url:url.href,listingType:kind,listingUrl:safe,position:candidate.position,...(validListingPass(candidate.passId)?{passId:candidate.passId}:{})});accepted.add(candidate.sku);changed=true;
  }
  // An acknowledgement-only batch must not allocate another 10k-element
  // queue snapshot. The scan above is still needed to preserve deduplication
  // and repair legacy rows; when that scan found no changes, retain the input
  // array so callers can safely avoid a redundant snapshot/write.
  return {queue:changed?[...jobs.values()]:input.queue,acceptedSkus:[...accepted],changed};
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

/** Explicit second pass only. Queue entries retain the original discovery
 * provenance and never depend on finding the product again in today's DOM. */
export function queueOzonEnrichment(queue:readonly OzonListingJob[],products:readonly OzonProduct[],sessionId:string,source:string,tabId:number,limit:number):OzonListingJob[]{
  const safe=safeOzonListingUrl(source);if(!safe)return [...queue];
  const origin=new URL(safe).origin,known=new Set(queue.map(job=>job.sku)),out=[...queue];
  for(const product of products){
    if(out.length>=limit)break;
    const c=product.captureSource;
    if(!c||product.detailsStatus!=='deferred'||known.has(product.sku)||c.sessionId&&c.sessionId!==sessionId)continue;
    const listing=safeOzonListingUrl(c.listingUrl),kind=ozonListingType(listing??undefined);
    if(!listing||!kind||ozonSku(product.url)!==product.sku)continue;
    const url=new URL(product.url);if(url.origin!==origin||new URL(listing).origin!==origin||url.username||url.password||url.port)continue;
    url.search='';url.hash='';
    known.add(product.sku);
    out.push({sessionId,tabId,sku:product.sku,url:url.href,listingType:kind,listingUrl:listing,position:c.position,passId:c.passId,renderDetails:true});
  }
  return out;
}


export const leaseTime=120_000;
export function claimable(job:OzonListingJob,generation:number,now:number){
  return job.tabId>=0&&claimableLease(job.lease,generation,now);
}
export function claimOzonJob(job:OzonListingJob,generation:number,owner:string,now:number):OzonListingJob{
  if(!claimable(job,generation,now))throw new Error('OZON_NOT_CLAIMABLE');
  return {...job,lease:issueJobLease(job.lease,generation,owner,now,leaseTime)};
}
export function ownsOzonClaim(current:OzonListingJob,claim:OzonListingJob,generation:number,now:number){
  return ownsJobLease(current.lease,claim.lease,generation,now)&&sameOzonListingJob(current,claim);
}
