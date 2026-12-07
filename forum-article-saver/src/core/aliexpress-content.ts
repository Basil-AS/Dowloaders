import { browser } from 'wxt/browser';
import { aliKind, aliPageKey, captureAli, formatAli, mergeAliSellers, type AliCapture, type AliFormat, type AliSeller } from './aliexpress';
import { copyTextToClipboard } from './clipboard';

// Manual public store enrichment: a bounded, ordinary same-origin GET.
const storeCache=new Map<string,{seller:AliSeller;expires:number}>();
let storeBlocked=false;
async function withStore(c:AliCapture|null,loadStore:boolean):Promise<AliCapture|null>{
  if(!c||c.kind!=='product'||!c.sellers[0])return c;
  const store=c.sellers[0];
  const cached=storeCache.get(store.storeId);
  if(cached&&cached.expires>Date.now())return {...c,sellers:mergeAliSellers(c.sellers,[cached.seller]),storeEnrichment:'loaded'};
  if(!loadStore)return c;
  if(storeBlocked)return {...c,storeEnrichment:'rate-limited'};
  const key=aliPageKey(location.href);
  const target=new URL('/store/'+store.storeId,location.origin);
  const abort=new AbortController();const timer=setTimeout(()=>abort.abort(),9000);
  try{
    const response=await fetch(target.href,{method:'GET',credentials:'same-origin',redirect:'error',signal:abort.signal});
    if(response.status===403||response.status===429){storeBlocked=true;return {...c,storeEnrichment:'rate-limited'};}
    if(!response.ok||!response.body)return {...c,storeEnrichment:'unavailable'};
    const reader=response.body.getReader(),decoder=new TextDecoder();let size=0,html='';
    try{
      while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
        if(size>4_000_000){await reader.cancel();return {...c,storeEnrichment:'unavailable'};}
        html+=decoder.decode(value,{stream:true});
      }
      html+=decoder.decode();
    }finally{reader.releaseLock();}
    if(aliPageKey(location.href)!==key)return null;
    const seller=captureAli(new DOMParser().parseFromString(html,'text/html'),target,false)?.sellers[0];
    if(!seller||seller.storeId!==store.storeId)return {...c,storeEnrichment:'unavailable'};
    if(storeCache.size>=32)storeCache.delete(storeCache.keys().next().value!);
    storeCache.set(store.storeId,{seller,expires:Date.now()+10*60_000});
    return {...c,sellers:mergeAliSellers(c.sellers,[seller]),storeEnrichment:'loaded'};
  }catch{return {...c,storeEnrichment:'unavailable'};}finally{clearTimeout(timer);}
}
export async function readAliPage(includeListing: boolean,loadStore=false): Promise<AliCapture | null> {
  const key=aliPageKey(location.href);if(!key)return null;
  let latest:AliCapture|null=null;
  for(let i=0;i<14;i++){
    if(aliPageKey(location.href)!==key)return null;
    latest=captureAli(document,new URL(location.href),includeListing);
    if(latest && (latest.kind==='product'?latest.products[0]?.price!=null||!!latest.products[0]?.description:
      latest.kind==='store'?latest.sellers.length>0&&(!includeListing||latest.products.length>0):
      !includeListing||latest.products.length>0))return withStore(latest,loadStore);
    await new Promise(resolve=>setTimeout(resolve,350));
  }
  return aliPageKey(location.href)===key?withStore(latest,loadStore):null;
}
export async function copyAliPage(format:AliFormat):Promise<{ok:boolean;error?:string}>{
  try{
    const c=await readAliPage(true);
    if(!c||(!c.products.length&&!c.sellers.length))return {ok:false,error:'AliExpress: no public product/store data'};
    await copyTextToClipboard(formatAli(c.products,c.sellers,format));
    return {ok:true};
  }catch(e){return {ok:false,error:String((e as Error).message??e)};}
}
export function revealAliDetails():boolean{
  if(aliKind(location.href)!=='product')return false;
  const target=document.querySelector('[id="characteristics_anchor"], [class*="SnowProductContent_SnowProductContent__heading__"]');
  if(!target)return false;
  target.scrollIntoView({block:'center',behavior:'auto'});
  return true;
}
/** Only observe already-open pages; never replay private APIs, cookies, or click checkout/coupon controls. */
export function createAliWatcher(){
  let stop=()=>{};
  return {
    stop:()=>stop(),
    watch(sessionId:string,includeListing:boolean,initial:AliCapture|null){
      stop();
      let stopped=false,sending=false;
      let timer:ReturnType<typeof setTimeout>|undefined;
      let last=0;
      const key=aliPageKey(location.href);
      const fingerprint=(c:AliCapture|null)=>JSON.stringify(c&&{
        ...c,products:c.products.map(p=>({...p,capturedAt:'',promoRemainingText:null})),
        sellers:c.sellers.map(s=>({...s,capturedAt:''})),
      });
      let previous=fingerprint(initial);
      const schedule=()=>{
        if(stopped||timer)return;
        timer=setTimeout(()=>{timer=undefined;void update();},Math.max(800,last+3000-Date.now()));
      };
      const update=async()=>{
        if(stopped||sending)return;
        if(!key||aliPageKey(location.href)!==key){stop();return;}
        if(document.visibilityState==='hidden')return;
        last=Date.now();
        const c=captureAli(document,new URL(location.href),includeListing);
        if(!c||(!c.products.length&&!c.sellers.length))return;
        const next=fingerprint(c);if(next===previous)return;
        sending=true;
        try{
          const accepted=await browser.runtime.sendMessage({type:'fas/ali-observed',sessionId,capture:c});
          if(accepted===true)previous=next;else stop();
        }catch{stop();}finally{sending=false;if(!stopped)schedule();}
      };
      const observer=new MutationObserver(schedule);
      observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','href','title']});
      const changed=(changes:Record<string,{newValue?:unknown}>,area:string)=>{
        if(area!=='local'||!changes.aliSession)return;
        const s=changes.aliSession.newValue as {id?:string;active?:boolean;includeListing?:boolean}|undefined;
        if(!s?.active||s.id!==sessionId||!!s.includeListing!==includeListing)stop();
      };
      browser.storage.onChanged.addListener(changed);
      document.addEventListener('visibilitychange',schedule);
      stop=()=>{
        stopped=true;if(timer)clearTimeout(timer);observer.disconnect();
        browser.storage.onChanged.removeListener(changed);
        document.removeEventListener('visibilitychange',schedule);
      };
      schedule();
    },
  };
}
