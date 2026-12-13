import {browser} from 'wxt/browser';
import {runHelperTask,markPriceHelper,forgetPriceHelper,boundedRead} from './price-helper-tabs';
import {ozonSku,mergeOzonProduct,type OzonProduct} from './ozon';
import {readRenderedOzonTab} from './pipeline';
export interface OzonReadResult {product?:OzonProduct;error?:string;status?:number;retryAfterMs?:number|null}
const wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
/** Normal browser navigation, only for a product with explicitly deferred details.
 * Share the existing helper budget and provider request pacing; never bypass verification. */
export function renderOzonDetails(sourceTabId:number,value:string,allowed:()=>Promise<boolean>,navigate:(work:()=>Promise<boolean>)=>Promise<boolean|undefined>):Promise<OzonReadResult>{
  return runHelperTask(()=>render(sourceTabId,value,allowed,navigate),'Ozon');
}
async function render(sourceTabId:number,value:string,allowed:()=>Promise<boolean>,navigate:(work:()=>Promise<boolean>)=>Promise<boolean|undefined>):Promise<OzonReadResult>{
  const sku=ozonSku(value);
  if(!sku)return {error:'IDENTITY_MISMATCH'};
  const target=new URL(value);target.search='';target.hash='';
  let id:number|undefined,best:OzonProduct|undefined;
  try{
    if(!await allowed())return {error:'CANCELLED'};
    const source=await browser.tabs.get(sourceTabId);
    if(!source.url||source.incognito||new URL(source.url).origin!==target.origin)return {error:'TAB_UNAVAILABLE'};
    if(!await browser.permissions.contains({origins:[target.origin+'/*']}))return {error:'PERMISSION'};
    const tab=await browser.tabs.create({windowId:source.windowId,active:false,url:'about:blank'});
    id=tab.id;if(id==null)return {error:'TAB_UNAVAILABLE'};
    markPriceHelper(id);
    const blankDeadline=Date.now()+5000;let ready=false;
    while(Date.now()<blankDeadline){
      if(!await allowed())return {error:'CANCELLED'};
      const current=await browser.tabs.get(id);
      if(current.active||current.discarded||current.url&&current.url!=='about:blank')return {error:'TAB_UNAVAILABLE'};
      if(current.status==='complete'){ready=true;break;}
      await wait(100);
    }
    if(!ready)return {error:'TIMEOUT'};
    const started=await navigate(async()=>{if(!await allowed())return false;await browser.tabs.update(id!,{url:target.href});return true;});
    if(!started)return {error:'CANCELLED'};
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){
      if(!await allowed())return {error:'CANCELLED'};
      const current=await browser.tabs.get(id);
      if(current.active||current.discarded)return {error:'TAB_UNAVAILABLE'};
      if(current.status==='complete'&&current.url&&current.url!=='about:blank'){
        if(new URL(current.url).origin!==target.origin)return {error:'REDIRECTED'};
        let result:OzonReadResult;
        try{result=await boundedRead(readRenderedOzonTab(id,target.href),Math.min(4000,deadline-Date.now()));}
        catch{result={error:'MESSAGING'};}
        if(!await allowed())return {error:'CANCELLED'};
        if(result.status&&[401,403,429,503].includes(result.status))return result;
        if(ozonSku(current.url)!==sku)return {error:'IDENTITY_MISMATCH'};
        if(result.product?.sku===sku){
          best=mergeOzonProduct(best,result.product);
          if(best.detailsStatus==='observed')return {product:best};
        }
      }
      await wait(650);
    }
    return best?{product:best,error:'LAZY_DETAILS_UNAVAILABLE'}:{error:'LAZY_DETAILS_UNAVAILABLE'};
  }catch{return {product:best,error:'TAB_UNAVAILABLE'};}
  finally{
    if(id!=null){
      try{const tab=await browser.tabs.get(id);if(!tab.active)await browser.tabs.remove(id);}catch{/* closed */}
      forgetPriceHelper(id);
    }
  }
}
