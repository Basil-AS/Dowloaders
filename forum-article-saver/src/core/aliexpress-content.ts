import { browser } from 'wxt/browser';
import { aliKind, aliPageKey, captureAli, formatAli, hasAliDetails, inspectAliDocument, mergeAliSellers, aliProductId, aliStoreId, type AliCapture, type AliFormat, type AliSeller, type AliFetchResult } from './aliexpress';
import { copyTextToClipboard } from './clipboard';

/** Same approach as Ozon: ordinary, bounded public HTML GET from an open
 * marketplace tab. No private API, challenge workaround or alternate identity. */
export async function fetchAliDocument(value:string):Promise<AliFetchResult>{
  const source=new URL(location.href);
  const target=new URL(value);
  const kind=aliKind(target);
  if(!aliKind(source)||!(kind==='product'||kind==='store'))return {error:'Invalid AliExpress document',diagnostic:{code:'IDENTITY_MISMATCH'}};
  // Canonical public path and selected SKU only; never replay tracking params.
  const canonical=aliPageKey(target);
  if(!canonical)return {error:'Invalid AliExpress document',diagnostic:{code:'IDENTITY_MISMATCH'}};
  const clean=new URL(canonical);const request=new URL(clean.pathname+clean.search,source.origin);
  const abort=new AbortController();const timer=setTimeout(()=>abort.abort(),12000);
  try{
    const response=await fetch(request.href,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'follow',signal:abort.signal});
    if(response.status===401||response.status===403||response.status===429){
      const after=response.headers.get('retry-after');
      const delay=after==null?0:/^\d+$/.test(after)?Number(after)*1000:Date.parse(after)-Date.now();
      return {error:'AliExpress HTTP '+response.status,blocked:true,retryAfterMs:Number.isFinite(delay)?Math.max(0,delay):0,diagnostic:{code:'HTTP_ERROR',status:response.status}};
    }
    if(!response.ok)return {error:'AliExpress HTTP '+response.status,diagnostic:{code:'HTTP_ERROR',status:response.status}};
    const final=new URL(response.url||request.href);
    if(final.origin!==source.origin||aliKind(final)!==kind||
      (kind==='product'?aliProductId(final)!==aliProductId(request):aliStoreId(final)!==aliStoreId(request)))return {error:'AliExpress redirected to a different document',blocked:true,diagnostic:{code:'IDENTITY_MISMATCH',status:response.status}};
    if(!(response.headers.get('content-type')??'').toLowerCase().includes('text/html')||!response.body)return {error:'AliExpress did not return HTML',diagnostic:{code:'NOT_HTML',status:response.status}};
    if(Number(response.headers.get('content-length'))>8_000_000)return {error:'AliExpress HTML exceeds limit',diagnostic:{code:'TOO_LARGE',status:response.status}};
    const reader=response.body.getReader(),decoder=new TextDecoder();let size=0,html='';
    try{
      while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
        if(size>8_000_000){await reader.cancel();return {error:'AliExpress HTML exceeds limit',diagnostic:{code:'TOO_LARGE',status:response.status}};}
        html+=decoder.decode(value,{stream:true});
      }
      html+=decoder.decode();
    }finally{reader.releaseLock();}
    // The response is bound to the exact requested product/store above.
    // Moving between catalogs in the same SPA document does not invalidate it.
    if(location.origin!==source.origin||!aliKind(location.href))return {error:'Source tab navigated',diagnostic:{code:'NAVIGATED'}};
    const doc=new DOMParser().parseFromString(html,'text/html');
    const result=inspectAliDocument(doc,request);
    return {...result,diagnostic:{...result.diagnostic!,status:response.status,bytes:size}};
  }catch{return {error:'AliExpress request failed or timed out',diagnostic:{code:'REQUEST_FAILED'}};}finally{clearTimeout(timer);}
}

/** Called only in the temporary tab created for a requested marketplace card. */
export function readRenderedAliPage(expected:string):AliFetchResult {
  const target=new URL(expected);
  const here=new URL(location.href);
  if(aliPageKey(here)!==aliPageKey(target)||here.origin!==target.origin)
    return {error:'AliExpress: страница перенаправлена',blocked:true,diagnostic:{code:'IDENTITY_MISMATCH'}};
  return inspectAliDocument(document,here);
}

// Manual public store enrichment uses the same restricted document reader.
const storeCache=new Map<string,{seller:AliSeller;expires:number}>();
let storeBlocked=false;
async function withStore(c:AliCapture|null,loadStore:boolean):Promise<AliCapture|null>{
  if(!c||c.kind!=='product'||!c.sellers[0])return c;
  const store=c.sellers[0];
  const cached=storeCache.get(store.storeId);
  if(cached&&cached.expires>Date.now())return {...c,sellers:mergeAliSellers(c.sellers,[cached.seller]),storeEnrichment:'loaded'};
  if(!loadStore)return c;
  if(storeBlocked)return {...c,storeEnrichment:'rate-limited'};
  const result=await fetchAliDocument(store.url);
  if(result.blocked){storeBlocked=true;return {...c,storeEnrichment:'rate-limited'};}
  const seller=result.capture?.sellers[0];
  if(!seller||seller.storeId!==store.storeId)return {...c,storeEnrichment:'unavailable'};
  if(storeCache.size>=32)storeCache.delete(storeCache.keys().next().value!);
  storeCache.set(store.storeId,{seller,expires:Date.now()+10*60_000});
  return {...c,sellers:mergeAliSellers(c.sellers,[seller]),storeEnrichment:'loaded'};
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
  if(aliPageKey(location.href)!==key||latest?.kind==='product'&&!hasAliDetails(latest.products[0]))return null;
  return withStore(latest,loadStore);
}
export async function copyAliPage(format:AliFormat):Promise<{ok:boolean;error?:string}>{
  try{
    if(aliKind(location.href)!=='product')return {ok:false,error:'Start recording to collect the listing or store'};
    const c=await readAliPage(false);
    if(!c||!c.products.length)return {ok:false,error:'AliExpress: no public product/store data'};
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
      let heartbeat:ReturnType<typeof setInterval>|undefined;
      let key=aliPageKey(location.href);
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
        const currentKey=aliPageKey(location.href);
        if(!currentKey){stop();return;}
        // Same-document category/filter/page navigation must not permanently
        // detach the observer, even before a tabs.onUpdated event arrives.
        if(currentKey!==key){key=currentKey;previous='';}
        // A popup or another tab may hide the listing. Already-loaded cards remain discoverable.
        last=Date.now();
        const c=captureAli(document,new URL(location.href),includeListing);
        if(!c||(!c.products.length&&!c.sellers.length))return;
        const next=fingerprint(c);if(next===previous)return;
        sending=true;
        try{
          const accepted=await browser.runtime.sendMessage({type:'fas/ali-observed',sessionId,capture:c});
          if(accepted===true)previous=next;
          else if(aliPageKey(location.href)===c.pageKey)stop();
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
      heartbeat=setInterval(()=>{schedule();void browser.runtime.sendMessage({type:'fas/ali-wake',sessionId}).catch(()=>{});},5000);
      document.addEventListener('visibilitychange',schedule);
      stop=()=>{
        stopped=true;if(timer)clearTimeout(timer);if(heartbeat)clearInterval(heartbeat);observer.disconnect();
        browser.storage.onChanged.removeListener(changed);
        document.removeEventListener('visibilitychange',schedule);
      };
      schedule();
    },
  };
}
