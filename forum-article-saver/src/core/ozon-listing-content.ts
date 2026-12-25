import { browser } from 'wxt/browser';
import {RateLimitError,parseRetryAfter} from './http';
import { ozonSku, parseOzonProduct, type OzonProduct } from './ozon';
import { safeOzonListingUrl, isEligibleOzonListingPath, scanOzonListing, OzonListingBuffer, admitOzonListingBuffer } from './ozon-listing';
import { DEFAULT_SETTINGS, loadSettings, watchSettings } from './settings';

/**
 * Fetch a public product document while staying in the user's Ozon tab.
 * No tabs/windows are created and no background API or captcha bypass is used.
 * Reject oversized, redirected or unsupported responses rather than recording
 * incomplete/mismatched products as if they were valid.
 */
export async function fetchOzonListingProduct(value: string): Promise<OzonProduct> {
  const page = new URL(location.href);
  const target = new URL(value);
  const sku = ozonSku(target);
  if (!isEligibleOzonListingPath(page) || !sku || page.origin !== target.origin) throw new Error('Invalid Ozon listing product URL');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(target.href, {
      method: 'GET', credentials: 'same-origin', cache: 'no-store',
      redirect: 'follow', signal: controller.signal,
    });
    if([401,403,429,503].includes(res.status))throw new RateLimitError(res.status,parseRetryAfter(res.headers.get('retry-after')));
    if (!res.ok) throw new Error('Ozon product HTTP ' + res.status);
    if (new URL(res.url).origin !== page.origin || ozonSku(res.url) !== sku) throw new Error('Ozon redirected to another product');
    if (!(res.headers.get('content-type') ?? '').toLowerCase().includes('text/html')) throw new Error('Ozon did not return HTML');
    const maxBytes = 5 * 1024 * 1024;
    if (Number(res.headers.get('content-length')) > maxBytes) throw new Error('Ozon HTML exceeds limit');
    const html = await res.text();
    if (html.length > maxBytes) throw new Error('Ozon HTML exceeds limit');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if(/captcha|access denied|too many requests|проверка безопасности|доступ ограничен|подтвердите, что вы не робот|verify you are human/i.test(doc.title)||doc.querySelector('iframe[src*="captcha"],form[action*="captcha"],[data-testid="captcha"]'))throw new RateLimitError(403,null);
    const product = parseOzonProduct(doc, target);
    if (!product || product.sku !== sku) throw new Error('Ozon product not present in fetched HTML');
    return {...product,detailSource:'html'};
  } finally { clearTimeout(timeout); }
}

/**
 * Watches only the loaded main search/category/seller result container.
 * Its only task is reporting visible candidates; background controls all
 * network fetching with one global bounded rate-limited queue.
 */
export function createOzonListingWatcher() {
  let stop=()=>{},refresh=()=>{},currentSession:string|null=null;
  return {
    stop:()=>stop(),
    watch(sessionId:string){
      // A catalog URL change in the same document is not a new recording.
      if(currentSession===sessionId){refresh();return;}
      stop();currentSession=sessionId;
      let stopped=false,sending=false,foundResults=false,lastScanAt=0;
      let timer:ReturnType<typeof setTimeout>|undefined;
      let previousSource=safeOzonListingUrl(location.href,true),buffer=new OzonListingBuffer();
      let batchSize=DEFAULT_SETTINGS.ozon.batchSize,settingsChanged=false;
      const unwatch=watchSettings(s=>{settingsChanged=true;batchSize=s.ozon.batchSize;});
      void loadSettings().then(s=>{if(!settingsChanged)batchSize=s.ozon.batchSize;},()=>{});
      const schedule=()=>{
        if(stopped||timer)return;
        timer=setTimeout(()=>{timer=undefined;collect();},100);
      };
      // DOM observation must not wait for storage acknowledgements. In a
      // virtualized list, rows can disappear while a previous batch is sent.
      const collect=()=>{
        if(stopped)return;
        const source=safeOzonListingUrl(location.href,true);
        if(!source){stop();return;}
        if(previousSource!==source){buffer=new OzonListingBuffer();previousSource=source;foundResults=false;}
        lastScanAt=Date.now();
        try{
          const remaining=10000-buffer.size;
          if(remaining>0||!foundResults){
            const result=scanOzonListing(document,new URL(source),remaining,buffer.known());
            buffer.observe(result.candidates);foundResults=result.foundResults;
          }
        }catch{/* Retry on the next observation or fallback sweep. */}
        void flush();
      };
      const flush=async()=>{
        if(stopped||sending||!previousSource)return;
        const source=previousSource,observed=buffer,initialSize=observed.size;
        const current=()=>!stopped&&buffer===observed&&safeOzonListingUrl(location.href,true)===source;
        if(!current())return;
        sending=true;
        try{
          await admitOzonListingBuffer(observed,batchSize,async candidates=>{
            const value=await browser.runtime.sendMessage({type:'fas/ozon-listing-candidates',sessionId,sourceUrl:source,candidates}) as {ok?:boolean;acceptedSkus?:string[]}|undefined;
            return value?.ok&&Array.isArray(value.acceptedSkus)?value.acceptedSkus:[];
          },current);
          if(current())await browser.runtime.sendMessage({type:'fas/ozon-listing-scan-status',sessionId,sourceUrl:source,
            foundResults,candidateCount:observed.size,hasCandidates:observed.waiting>0}).catch(()=>{});
        }catch{/* Retry buffered rows after suspension or temporary storage failure. */}
        finally{
          sending=false;
          if(!stopped&&(buffer!==observed||observed.size>initialSize))void flush();
        }
      };
      const observer=new MutationObserver(schedule);
      observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['href','data-widget','data-index']});
      const changed=(changes:Record<string,{newValue?:unknown}>,area:string)=>{
        if(area!=='local'||!changes.ozonStateV4)return;
        const s=changes.ozonStateV4.newValue as {id?:string;active?:boolean;paused?:boolean;listingEnabled?:boolean}|undefined;
        if(!s?.active||s.paused||!s.listingEnabled||s.id!==sessionId)stop();
      };
      browser.storage.onChanged.addListener(changed);
      document.addEventListener('visibilitychange',schedule);
      window.addEventListener('scroll',schedule,{passive:true});
      const pageHide=()=>{collect();};
      window.addEventListener('pagehide',pageHide);
      // Mutations/scrolls discover rows immediately; retry admission without
      // rebuilding the whole DOM index every two seconds on an idle catalog.
      const retryTimer=setInterval(()=>{
        if(safeOzonListingUrl(location.href)!==previousSource||Date.now()-lastScanAt>=10000)schedule();
        else if(buffer.waiting)void flush();
      },2000);
      stop=()=>{
        stopped=true;currentSession=null;refresh=()=>{};
        clearTimeout(timer);clearInterval(retryTimer);observer.disconnect();unwatch();
        browser.storage.onChanged.removeListener(changed);
        document.removeEventListener('visibilitychange',schedule);
        window.removeEventListener('scroll',schedule);
        window.removeEventListener('pagehide',pageHide);
      };
      refresh=schedule;
      collect();
    },
  };
}
