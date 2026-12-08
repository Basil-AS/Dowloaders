import { exportRate } from './customs-export-rate';
import { fetchWbMetadata } from './wildberries-metadata';
import { browser } from 'wxt/browser';
import { captureWb,wbKind,wbPageKey,wbProductId,formatWb,type WbCapture } from './wildberries';
import { copyTextToClipboard } from './clipboard';
const sleep=(n:number)=>new Promise<void>(r=>setTimeout(r,n));
function blocked():boolean{
  // Restriction text only in an explicit challenge or page-level title, not a
  // product description or user-generated review.
  const title=document.title;
  const body=!document.querySelector('.product-page,.catalog-page')?document.body?.innerText?.trim()??'':'';
  if(body.length<1500&&/^(?:HTTP\s*)?(?:403|429)\b|\b(?:too many requests|access denied|доступ ограничен|подтвердите, что вы не робот)\b/i.test(body))return true;
  return /(?:проверка безопасности|подтвердите, что вы не робот|доступ ограничен|access denied|too many requests|captcha)/i.test(title)||
    !!document.querySelector('iframe[src*="captcha"], form[action*="captcha"], [data-testid="captcha"]');
}
export interface WbReadResult{capture?:WbCapture;error?:string;blocked?:boolean}
export async function readWbPage(includeListing=true,expand=false,expected?:string):Promise<WbReadResult>{
  const key=wbPageKey(location.href),kind=wbKind(location.href);
  if(!key||!kind||expected&&wbPageKey(expected)!==key)return {error:'IDENTITY_MISMATCH'};
  let last:WbCapture|null=null;
  for(let i=0;i<16;i++){
    if(wbPageKey(location.href)!==key)return {error:'NAVIGATED'};
    if(blocked())return {error:'VERIFICATION',blocked:true};
    last=captureWb(document,new URL(location.href),includeListing);
    if(last&&(kind==='product'?(last.products[0]?.price!=null||last.products[0]?.walletPrice!=null):kind==='store'?last.sellers.length>0&&(!includeListing||last.products.length>0):last.products.length>0||!includeListing))break;
    await sleep(350);
  }
  if(!last||kind==='product'&&!last.products.length||kind==='store'&&!last.sellers.length&&(!includeListing||!last.products.length))return {error:'DETAILS_MISSING'};
  if(expand&&kind==='product'&&last.products[0]?.detailsLevel!=='expanded'){
    // Same button a person uses to reveal product information. No clicks on
    // checkout, reviews, login, captcha or seller controls.
    const root=document.querySelector('.product-page[data-testid="'+wbProductId(location.href)+'"]');
    const button=root?.querySelector<HTMLButtonElement>('[data-testid="product-characteristics-button"]');
    if(button&&button.textContent?.trim()==='Характеристики и описание'&&!button.disabled){
      button.click();
      for(let i=0;i<10;i++){
        await sleep(350);
        if(wbPageKey(location.href)!==key)return {error:'NAVIGATED'};
        if(blocked())return {error:'VERIFICATION',blocked:true};
        const c=captureWb(document,new URL(location.href),false);
        if(c?.products[0]?.detailsLevel==='expanded'){last=c;break;}
      }
    }
  }
  if(expand&&kind==='product'&&last.products[0]&&(!last.products[0].description||last.products[0].detailsLevel!=='expanded')){
    const enriched=await fetchWbMetadata(last.products[0]);
    if(wbPageKey(location.href)!==key)return {error:'NAVIGATED'};
    if(enriched)last={...last,products:[enriched]};
  }
  return {capture:last};
}
export function createWbWatcher(){
  let observer:MutationObserver|undefined,timer:ReturnType<typeof setTimeout>|undefined,interval:ReturnType<typeof setInterval>|undefined;
  let generation=0;
  let unlisten:(()=>void)|undefined;
  const stop=()=>{generation++;observer?.disconnect();clearTimeout(timer);clearInterval(interval);unlisten?.();unlisten=undefined;};
  function watch(sessionId:string,includeListing:boolean,initial?:WbCapture){
    stop();
    const token=generation;
    let previous='',busy=false,key=wbPageKey(location.href);
    const signature=(c:WbCapture)=>JSON.stringify([c.pageKey,c.products.map(p=>{const {observedAt,...fields}=p;return fields;}),c.sellers]);
    if(initial)previous=signature(initial);
    const tick=async()=>{
      if(token!==generation||busy)return;
      const nextKey=wbPageKey(location.href);
      if(!nextKey){stop();return;}
      if(nextKey!==key){key=nextKey;previous='';}
      if(blocked())return;
      const c=captureWb(document,new URL(location.href),includeListing);
      if(!c||!c.products.length&&!c.sellers.length)return;
      const sig=signature(c);if(sig===previous)return;
      busy=true;
      try{
        const ok=await browser.runtime.sendMessage({type:'fas/wb-observed',sessionId,capture:c});
        if(token!==generation)return;
        if(ok===true)previous=sig;
        else if(wbPageKey(location.href)===c.pageKey)stop();
      }catch{/* worker may be restarting; next poll retries */}
      finally{busy=false;}
    };
    const debounce=()=>{clearTimeout(timer);timer=setTimeout(()=>void tick(),500);};
    observer=new MutationObserver(debounce);
    observer.observe(document.documentElement,{childList:true,subtree:true,characterData:true});
    const changed=(changes:Record<string,{newValue?:unknown}>,area:string)=>{
      if(area!=='local'||!changes.wbSession)return;
      const s=changes.wbSession.newValue as {id?:string;active?:boolean;includeListing?:boolean}|undefined;
      if(!s?.active||s.id!==sessionId||!!s.includeListing!==includeListing)stop();
    };
    browser.storage.onChanged.addListener(changed);unlisten=()=>browser.storage.onChanged.removeListener(changed);
    interval=setInterval(()=>void tick(),2500);
    debounce();
  }
  return {watch,stop};
}
export async function copyWbPage(format:'json'|'md'){
  try{
    const r=await readWbPage(true,false);
    if(!r.capture)throw Error(r.error??'DETAILS_MISSING');
    await copyTextToClipboard(formatWb(r.capture.products,r.capture.sellers,format,undefined,await exportRate(r.capture.products)));
    return {ok:true};
  }catch(e){return {ok:false,error:String(e)};}
}
