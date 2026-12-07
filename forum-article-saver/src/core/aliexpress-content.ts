import { browser } from 'wxt/browser';
import { aliKind, aliPageKey, captureAli, formatAli, type AliCapture, type AliFormat } from './aliexpress';
import { copyTextToClipboard } from './clipboard';

export async function readAliPage(includeListing: boolean): Promise<AliCapture | null> {
  const key=aliPageKey(location.href);if(!key)return null;
  let latest:AliCapture|null=null;
  for(let i=0;i<14;i++){
    if(aliPageKey(location.href)!==key)return null;
    latest=captureAli(document,new URL(location.href),includeListing);
    if(latest && (latest.kind==='product'?latest.products[0]?.price!=null||!!latest.products[0]?.description:
      latest.kind==='store'?latest.sellers.length>0&&(!includeListing||latest.products.length>0):
      !includeListing||latest.products.length>0))return latest;
    await new Promise(resolve=>setTimeout(resolve,350));
  }
  return aliPageKey(location.href)===key?latest:null;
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
