import { browser } from 'wxt/browser';
import { readWatchProductTab } from '../core/pipeline';
import { markPriceHelper,forgetPriceHelper,isPriceHelperTab,runHelperTask,boundedRead } from '../core/price-helper-tabs';
import { watchTarget,watchOrigins } from '../core/price-watch';
import { watchRouteMatches,watchProductMatches,hasWatchPrice,restricted,watchPriceFingerprint,type WatchRead } from '../core/price-watch-reader';
const wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
const granted=(url:string)=>browser.permissions.contains({origins:[new URL(url).origin+'/*']});
const normalize=(r:WatchRead|undefined,url:string):WatchRead=>{
  if(r?.product)return watchProductMatches(url,r.product)&&hasWatchPrice(r.product)?r:{error:'IDENTITY_MISMATCH'};
  return r??{error:'MESSAGING'};
};
export async function permittedWatchUrl(url:string):Promise<string|null>{
  const target=watchTarget(url);
  if(!target)return null;
  if(await granted(url))return url;
  // Reuse an existing canonical-alias grant; never request permissions in background.
  for(const origin of watchOrigins(url)){
    const candidate=new URL(url);candidate.host=new URL(origin.slice(0,-1)).host;
    if(watchRouteMatches(target.url,candidate.href)&&await granted(candidate.href))return candidate.href;
  }
  return null;
}
export function renderWatchProduct(url:string,allowed:()=>Promise<boolean>,mobile=false):Promise<WatchRead>{
  return mobile?read(url,allowed,true):runHelperTask(()=>read(url,allowed,false),watchTarget(url)?.market??'unknown');
}
async function read(url:string,allowed:()=>Promise<boolean>,mobile:boolean):Promise<WatchRead>{
  const target=watchTarget(url);
  if(!target)return {error:'IDENTITY_MISMATCH'};
  let id:number|undefined;
  try{
    if(!await allowed())return {error:'CANCELLED'};
    if(mobile){
      const tabs=await browser.tabs.query({active:true});
      const t=tabs.find(t=>t.id!=null&&!t.incognito&&!t.discarded&&!!t.url&&watchRouteMatches(target.url,t.url)&&!isPriceHelperTab(t.id));
      if(t?.id==null||!t.url)return {error:'OPEN_CARD_REQUIRED'};
      if(!await granted(t.url))return {error:'PERMISSION'};
      return normalize(await boundedRead(readWatchProductTab(t.id,target.url),8000),target.url);
    }
    const destination=await permittedWatchUrl(url);
    if(!destination)return {error:'PERMISSION'};
    const windows=await browser.windows.getAll({windowTypes:['normal']});
    const owner=windows.find(w=>w.focused&&!w.incognito&&w.id!=null)??windows.find(w=>!w.incognito&&w.id!=null);
    if(owner?.id==null)return {error:'TAB_UNAVAILABLE'};
    const tab=await browser.tabs.create({windowId:owner.id,active:false,url:'about:blank'});
    id=tab.id;if(id==null)return {error:'TAB_UNAVAILABLE'};
    markPriceHelper(id);
    if(tab.incognito)return {error:'TAB_UNAVAILABLE'};
    // Finish the initial blank navigation before starting the product navigation.
    // Otherwise Chromium can abort the new navigation while the tab is loading.
    const blankDeadline=Date.now()+5000;
    let blankReady=false;
    while(Date.now()<blankDeadline){
      if(!await allowed())return {error:'CANCELLED'};
      const blank=await boundedRead(browser.tabs.get(id),blankDeadline-Date.now());
      if(blank.active||blank.discarded||blank.url&&blank.url!=='about:blank')return {error:'TAB_UNAVAILABLE'};
      if(blank.status==='complete'){blankReady=true;break;}
      await wait(100);
    }
    if(!blankReady)return {error:'TIMEOUT'};
    if(!await allowed())return {error:'CANCELLED'};
    await browser.tabs.update(id,{url:destination});
    const deadline=Date.now()+35000;
    let last:WatchRead={error:'TAB_UNAVAILABLE'};
    let fingerprint='',stableSince=0,loadedAt=0,seenPrice=false;
    while(Date.now()<deadline){
      if(!await allowed())return {error:'CANCELLED'};
      const current=await browser.tabs.get(id);
      if(current.active||current.discarded)return {error:'TAB_UNAVAILABLE'};
      const actual=current.url;
      if(actual&&actual!=='about:blank'&&!watchRouteMatches(target.url,actual)){
        if(current.status==='complete'){
          const origin=new URL(actual).origin,original=new URL(target.url).origin;
          const knownAlias=watchOrigins(target.url).some(x=>x===origin+'/*');
          if(origin!==original&&!knownAlias)return {error:'REDIRECTED'};
          if(!await granted(actual))return {error:'PERMISSION'};
          try{const r=await boundedRead(readWatchProductTab(id,target.url),Math.min(6000,deadline-Date.now()));
            if(r?.blocked||restricted(r?.error))return r;
            if(r?.error==='SKU_MISMATCH'||r?.error==='SKU_UNVERIFIED')return r;
          }catch{/* report verified restriction/identity only */}
          return {error:'IDENTITY_MISMATCH'};
        }
      }else if(actual&&actual!=='about:blank'||!actual&&current.status==='complete'){
        if(!loadedAt)loadedAt=Date.now();
        if(actual&&!await granted(actual))return {error:'PERMISSION'};
        try{last=normalize(await boundedRead(readWatchProductTab(id,target.url),Math.min(6000,deadline-Date.now())),target.url);}
        catch(e){last={error:e instanceof Error&&e.message==='TIMEOUT'?'TIMEOUT':'MESSAGING'};}
        if(!await allowed())return {error:'CANCELLED'};
        if(last.blocked||restricted(last.error))return last;
        if(last.product){
          seenPrice=true;
          const signature=watchPriceFingerprint(last.product),now=Date.now();
          if(signature!==fingerprint){fingerprint=signature;stableSince=now;}
          if(now-loadedAt>=2500&&now-stableSince>=1300)return last;
        }else{fingerprint='';stableSince=0;}
      }
      await wait(650);
    }
    return last.product||seenPrice?{error:'PRICE_UNSTABLE'}:last.error==='TAB_UNAVAILABLE'?{error:'TIMEOUT'}:last;
  }catch(e){return {error:e instanceof Error&&e.message==='TIMEOUT'?'TIMEOUT':'TAB_UNAVAILABLE'};}
  finally{
    if(id!=null){
      try{await browser.tabs.remove(id);}catch{/* already closed */}
      forgetPriceHelper(id);
    }
  }
}
