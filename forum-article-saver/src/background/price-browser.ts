import { browser } from 'wxt/browser';
import { readWatchProductTab } from '../core/pipeline';
import { markPriceHelper,forgetPriceHelper } from '../core/price-helper-tabs';
import { isAliHelperTab } from '../core/aliexpress-rendered';
import { isWbHelperTab } from '../core/wildberries-rendered';
import { isPriceHelperTab } from '../core/price-helper-tabs';
import { watchTarget } from '../core/price-watch';
import { watchRouteMatches,watchProductMatches,hasWatchPrice,restricted,watchPriceFingerprint,type WatchRead } from '../core/price-watch-reader';
const wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
const granted=(url:string)=>browser.permissions.contains({origins:[new URL(url).origin+'/*']});
const normalize=(r:WatchRead|undefined,url:string):WatchRead=>{
  if(r?.product)return watchProductMatches(url,r.product)&&hasWatchPrice(r.product)?r:{error:'IDENTITY_MISMATCH'};
  return r??{error:'MESSAGING'};
};
let tail:Promise<unknown>=Promise.resolve();
/** A single normal browser navigation at a time for Ozon/Ali monitoring.
 * Uses browser session and normal redirects; no credential extraction, API
 * replay, header fabrication, CAPTCHA automation or direct anonymous fetch. */
export function renderWatchProduct(url:string,allowed:()=>Promise<boolean>,mobile=false):Promise<WatchRead>{
  const job=tail.then(()=>read(url,allowed,mobile));
  tail=job.catch(()=>{});return job;
}
async function read(url:string,allowed:()=>Promise<boolean>,mobile:boolean):Promise<WatchRead>{
  const target=watchTarget(url);
  if(!target)return {error:'IDENTITY_MISMATCH'};
  let id:number|undefined;
  try{
    if(!await allowed())return {error:'CANCELLED'};
    if(!await granted(target.url))return {error:'PERMISSION'};
    if(mobile){
      // Fenix may discard inactive tabs. Read only the explicitly opened
      // matching document; never silently reload a user's active tab.
      const tabs=await browser.tabs.query({active:true});
      const t=tabs.find(t=>t.id!=null&&!t.incognito&&!t.discarded&&t.status==='complete'&&!!t.url&&watchRouteMatches(target.url,t.url)&&!isPriceHelperTab(t.id)&&!isAliHelperTab(t.id)&&!isWbHelperTab(t.id));
      if(t?.id==null||!t.url)return {error:'OPEN_CARD_REQUIRED'};
      if(!await granted(t.url))return {error:'PERMISSION'};
      return normalize(await readWatchProductTab(t.id,target.url),target.url);
    }
    const tab=await browser.tabs.create({active:false,url:'about:blank'});
    id=tab.id;if(id==null)return {error:'TAB_UNAVAILABLE'};
    markPriceHelper(id);
    if(tab.incognito)return {error:'TAB_UNAVAILABLE'};
    if(!await allowed())return {error:'CANCELLED'};
    await browser.tabs.update(id,{url:target.url});
    const deadline=Date.now()+25000;
    let last:WatchRead={error:'TAB_UNAVAILABLE'};
    let fingerprint='',stableSince=0,loadedAt=0;
    while(Date.now()<deadline){
      if(!await allowed())return {error:'CANCELLED'};
      const current=await browser.tabs.get(id);
      if(current.active||current.discarded)return {error:'TAB_UNAVAILABLE'};
      if(current.status==='complete'&&current.url&&current.url!=='about:blank'){
        if(!loadedAt)loadedAt=Date.now();
        if(!watchRouteMatches(target.url,current.url)){
          // A same-site restriction page can be inspected with an existing
          // grant, but no other product or external redirect is accepted.
          const origin=new URL(current.url).origin;
          const original=new URL(target.url).origin;
          const knownAlias=target.market==='AliExpress'&&['https://aliexpress.ru','https://www.aliexpress.ru'].includes(origin)||
            target.market==='Ozon'&&['https://ozon.ru','https://www.ozon.ru'].includes(origin);
          if(origin!==original&&!knownAlias)return {error:'REDIRECTED'};
          if(!await granted(current.url))return {error:'PERMISSION'};
          try{
            const r=await readWatchProductTab(id,target.url);
            if(r?.blocked||restricted(r?.error))return r;
          }catch{/* report redirect without inventing a restriction */}
          return {error:'IDENTITY_MISMATCH'};
        }
        if(!await granted(current.url))return {error:'PERMISSION'};
        try{last=normalize(await readWatchProductTab(id,target.url),target.url);}
        catch{last={error:'MESSAGING'};}
        if(last.blocked||restricted(last.error))return last;
        if(last.product){
          const signature=watchPriceFingerprint(last.product),now=Date.now();
          if(signature!==fingerprint){fingerprint=signature;stableSince=now;}
          if(now-loadedAt>=2500&&now-stableSince>=1300)return last;
        }else{fingerprint='';stableSince=0;}
        // Hydration may initially show an empty or previous SPA widget.
      }
      await wait(650);
    }
    return last.product?{error:'NO_PRICE'}:last;
  }catch{return {error:'TAB_UNAVAILABLE'};}
  finally{
    if(id!=null){
      try{const tab=await browser.tabs.get(id);if(!tab.active)await browser.tabs.remove(id);}catch{/* already closed */}
      forgetPriceHelper(id);
    }
  }
}
