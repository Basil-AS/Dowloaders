import { browser } from 'wxt/browser';
import {RateLimitError,parseRetryAfter} from './http';
import { ozonSku, parseOzonProduct, type OzonProduct } from './ozon';
import { safeOzonListingUrl, ozonListingType, scanOzonListing, OzonListingBuffer } from './ozon-listing';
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
  if (!ozonListingType(page) || !sku || page.origin !== target.origin) throw new Error('Invalid Ozon listing product URL');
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
      let stopped=false,scanning=false;
      let timer:ReturnType<typeof setTimeout>|undefined;
      let previousSource=safeOzonListingUrl(location.href),buffer=new OzonListingBuffer();
      let batchSize=DEFAULT_SETTINGS.ozon.batchSize,settingsChanged=false;
      const unwatch=watchSettings(s=>{settingsChanged=true;batchSize=s.ozon.batchSize;});
      void loadSettings().then(s=>{if(!settingsChanged)batchSize=s.ozon.batchSize;},()=>{});
      const schedule=()=>{
        if(stopped||timer)return;
        timer=setTimeout(()=>{timer=undefined;void scan();},100);
      };
      const scan=async()=>{
        if(stopped||scanning)return;
        const source=safeOzonListingUrl(location.href);
        if(!source){stop();return;}
        if(previousSource!==source){buffer=new OzonListingBuffer();previousSource=source;}
        const observed=buffer;
        scanning=true;
        try{
          const result=scanOzonListing(document,new URL(source),10000,observed.known());
          observed.observe(result.candidates);
          const pending=observed.batch(10000);
          // Submit every already-observed batch immediately. The background
          // serializes durable admission and only then acknowledges it.
          // No wait for the detail workers or a timer between batches.
          const sends:Promise<void>[]=[];
          for(let offset=0;offset<pending.length;offset+=batchSize){
            const candidates=pending.slice(offset,offset+batchSize);
            const submitted=new Set(candidates.map(c=>c.sku));
            sends.push(browser.runtime.sendMessage({type:'fas/ozon-listing-candidates',sessionId,sourceUrl:source,candidates})
              .then(value=>{
                const accepted=value as {ok?:boolean;acceptedSkus?:string[]}|undefined;
                if(accepted?.ok)observed.acknowledge((accepted.acceptedSkus??[]).filter(sku=>submitted.has(sku)));
              },()=>{}));
          }
          await Promise.all(sends);
          if(stopped||safeOzonListingUrl(location.href)!==source)return;
          await browser.runtime.sendMessage({type:'fas/ozon-listing-scan-status',sessionId,sourceUrl:source,
            foundResults:result.foundResults,candidateCount:observed.size,hasCandidates:observed.waiting>0}).catch(()=>{});
        }catch{/* Retry after suspension or temporary storage failure. */}
        finally{scanning=false;if(!stopped&&safeOzonListingUrl(location.href)!==source)schedule();}
      };
      const observer=new MutationObserver(schedule);
      observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['href','data-widget','data-index']});
      const changed=(changes:Record<string,{newValue?:unknown}>,area:string)=>{
        if(area!=='local'||!changes.ozonSession)return;
        const s=changes.ozonSession.newValue as {id?:string;active?:boolean;paused?:boolean;listingEnabled?:boolean}|undefined;
        if(!s?.active||s.paused||!s.listingEnabled||s.id!==sessionId)stop();
      };
      browser.storage.onChanged.addListener(changed);
      document.addEventListener('visibilitychange',schedule);
      window.addEventListener('scroll',schedule,{passive:true});
      const pageHide=()=>{void scan();};
      window.addEventListener('pagehide',pageHide);
      const retryTimer=setInterval(schedule,2000);
      stop=()=>{
        stopped=true;currentSession=null;refresh=()=>{};
        clearTimeout(timer);clearInterval(retryTimer);observer.disconnect();unwatch();
        browser.storage.onChanged.removeListener(changed);
        document.removeEventListener('visibilitychange',schedule);
        window.removeEventListener('scroll',schedule);
        window.removeEventListener('pagehide',pageHide);
      };
      refresh=schedule;
      void scan();
    },
  };
}
