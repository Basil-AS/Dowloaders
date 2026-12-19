import { browser } from 'wxt/browser';
import { runHelperTask,markPriceHelper,forgetPriceHelper,waitForBlankHelper } from './price-helper-tabs';
import { wbKind,wbPageKey,wbProductId,wbStoreId,wbFullDetails } from './wildberries';
import { readWbTab } from './pipeline';
import type { WbReadResult } from './wildberries-content';
import { watchPriceFingerprint } from './price-watch-reader';
const helpers=new Set<number>();
export const isWbHelperTab=(id:number)=>helpers.has(id);
const wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
export const WB_BLOCK='priceBlock:Wildberries';
const NEXT='wbNetworkNextAt';
const COOLDOWN=11*60*60*1000;
/** A single ordinary navigation at a time shared by recording and monitoring.
 * No undocumented API replay, header fabrication, token handling or bypass.
 * The current browser's visible regional/payment terms apply. */
export function renderWbDocument(url:string,allowed:()=>Promise<boolean>,expand=true):Promise<WbReadResult>{
  return runHelperTask(()=>render(url,allowed,expand),'Wildberries');
}
async function render(url:string,allowed:()=>Promise<boolean>,expand:boolean):Promise<WbReadResult>{
  const key=wbPageKey(url),kind=wbKind(url);
  if(!key||!kind||kind==='listing')return {error:'IDENTITY_MISMATCH'};
  const target=new URL(key);
  let id:number|undefined;
  try{
    if(!await allowed())return {error:'CANCELLED'};
    if(!await browser.permissions.contains({origins:[target.origin+'/*']}))return {error:'PERMISSION'};
    const state=await browser.storage.local.get([WB_BLOCK,NEXT]);
    if(Number(state[WB_BLOCK])>Date.now())return {error:'MARKETPLACE_COOLDOWN',blocked:true};
    const delay=Math.max(0,Number(state[NEXT])||0)-Date.now();
    if(delay>0)await wait(Math.min(delay,15000));
    if(!await allowed())return {error:'CANCELLED'};
    const tab=await browser.tabs.create({active:false,url:'about:blank'});
    id=tab.id;if(id==null)return {error:'TAB_UNAVAILABLE'};
    helpers.add(id);markPriceHelper(id);
    const helperId=id;
    const blankError=await waitForBlankHelper(()=>browser.tabs.get(helperId),allowed);
    if(blankError)return {error:blankError};
    if(!await allowed())return {error:'CANCELLED'};
    await browser.tabs.update(id,{url:target.href});
    const deadline=Date.now()+24000;
    let last:WbReadResult={error:'DETAILS_MISSING'},best:WbReadResult|undefined;
    let signature='',stableSince=0,loadedAt=0,seenPrice=false;
    while(Date.now()<deadline){
      if(!await allowed())return {error:'CANCELLED'};
      const current=await browser.tabs.get(id);
      if(current.active)return {error:'HELPER_ACTIVATED'};
      if(current.discarded)return {error:'TAB_UNAVAILABLE'};
      if(current.status==='complete'&&current.url&&current.url!=='about:blank'){
        if(!loadedAt)loadedAt=Date.now();
        if(wbPageKey(current.url)!==key){
          await browser.storage.local.set({[WB_BLOCK]:Date.now()+COOLDOWN});
          return {error:'REDIRECT_OR_RESTRICTION',blocked:true};
        }
        let timer:ReturnType<typeof setTimeout>|undefined;
        try{
          last=await Promise.race([
            readWbTab(id,false,undefined,expand,key),
            new Promise<WbReadResult>(r=>{timer=setTimeout(()=>r({error:'TIMEOUT'}),Math.max(1,deadline-Date.now()));})
          ]);
        }catch{last={error:'MESSAGING'};}
        finally{clearTimeout(timer);}
        if(!await allowed())return {error:'CANCELLED'};
        if(last.blocked){await browser.storage.local.set({[WB_BLOCK]:Date.now()+COOLDOWN});return last;}
        const c=last.capture;
        if(c?.pageKey===key){
          if(kind==='store'&&c.sellers.some(s=>s.id===wbStoreId(key)&&s.source==='store'))return last;
          const product=c.products.find(p=>p.id===wbProductId(key)&&p.source==='product'&&(p.price!=null||p.walletPrice!=null));
          if(kind==='product'&&product){
            if(!expand){
              seenPrice=true;const next=watchPriceFingerprint(product),now=Date.now();
              if(next!==signature){signature=next;stableSince=now;}
              if(now-loadedAt>=2500&&now-stableSince>=1300)return {...last,error:undefined};
            }else{
              if(wbFullDetails(product))return {...last,error:undefined};
              best={capture:c,error:'PARTIAL'};
              // A partial read can precede delayed hydration. Keep the best
              // result but allow another bounded read of this same document.
            }
          }
        }
        if(!last.capture?.products.some(p=>p.id===wbProductId(key)&&p.source==='product'&&(p.price!=null||p.walletPrice!=null))){signature='';stableSince=0;}
        if(last.error==='TIMEOUT')break;
      }
      await wait(350);
    }
    return best??{error:!expand&&seenPrice?'PRICE_UNSTABLE':last.error??'DETAILS_MISSING'};
  }catch(e){return {error:e instanceof Error&&e.message==='TIMEOUT'?'TIMEOUT':'TAB_UNAVAILABLE'};}
  finally{
    if(id!=null){
      try{const tab=await browser.tabs.get(id);if(!tab.active)await browser.tabs.remove(id);}catch{/* already closed */}
      helpers.delete(id);forgetPriceHelper(id);
      await browser.storage.local.set({[NEXT]:Date.now()+3000}).catch(()=>{});
    }
  }
}
