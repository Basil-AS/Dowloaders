import { exportRate } from './customs-export-rate';
import { browser } from 'wxt/browser';
import {ozonDetailExpanders} from './ozon-enrichment';
import { formatOzonProducts, mergeOzonProduct, ozonSku, ozonSnapshotFingerprint, parseOzonProduct, type OzonFormat, type OzonProduct } from './ozon';

export async function waitForOzonProduct(expand=false): Promise<OzonProduct | null> {
  const sku = ozonSku(location.href);
  if (!sku) return null;
  let latest: OzonProduct | null = null;
  for (let i = 0; i < 16; i++) {
    if (ozonSku(location.href) !== sku) return null;
    const current = parseOzonProduct(document, new URL(location.href));
    if(current)latest=mergeOzonProduct(latest??undefined,{...current,detailSource:'rendered'});
    if(latest && (latest.cardPrice !== null || latest.price !== null || latest.available === false)){
      if(!expand||latest.detailsStatus!=='deferred')return latest;
      revealOzonDetails();
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  return ozonSku(location.href) === sku && latest ? {...latest,...(expand&&latest.detailsStatus==='deferred'?{enrichmentWarning:'LAZY_DETAILS_UNAVAILABLE' as const}:{})} : null;
}

export async function copyOzonProduct(format: OzonFormat): Promise<{ ok: boolean; error?: string }> {
  try {
    const product = await waitForOzonProduct(true);
    if (!product) return { ok: false, error: 'Ozon: product not detected' };
    const value = formatOzonProducts([product],format,[],await exportRate([product]));
    try { await navigator.clipboard.writeText(value); }
    catch {
      const field = document.createElement('textarea');
      field.value = value;
      field.style.cssText = 'position:fixed;left:-10000px;top:0;';
      const prev = document.activeElement as HTMLElement | null;
      document.body.append(field);
      field.select();
      try { if (!document.execCommand('copy')) throw new Error('Clipboard unavailable'); }
      finally { field.remove(); prev?.focus(); }
    }
    return { ok: true };
  } catch (e) { return { ok: false, error: (e as Error).message }; }
}

const attemptedExpansion=new WeakSet<HTMLElement>();
export function revealOzonDetails(): boolean {
  if (!ozonSku(location.href)) return false;
  const button=ozonDetailExpanders(document).find(el=>!attemptedExpansion.has(el));
  if(button){attemptedExpansion.add(button);button.scrollIntoView({block:'center',behavior:'auto'});button.click();return true;}
  const target = document.querySelector('[id^="section-description"]') ?? document.querySelector('[id^="section-characteristics"]') ?? document.querySelector('[data-widget="paginator"]');
  if (!target) return false;
  target.scrollIntoView({ block: 'center', behavior: 'auto' });
  return true;
}

/** Read a normal browser-rendered product document without starting another recording. */
export function readRenderedOzonDetails(expected:string,status?:number):{product?:OzonProduct;error?:string;status?:number}{
  if(status!=null&&[401,403,429,503].includes(status))return {error:'HTTP '+status,status};
  if(/captcha|access denied|too many requests|проверка безопасности|доступ ограничен|подтвердите, что вы не робот|verify you are human/i.test(document.title)||document.querySelector('iframe[src*="captcha"],form[action*="captcha"],[data-testid="captcha"]'))return {error:'HTTP 403',status:403};
  if(!ozonSku(expected)||ozonSku(expected)!==ozonSku(location.href)||new URL(expected).origin!==location.origin)return {error:'IDENTITY_MISMATCH'};
  const product=parseOzonProduct(document,new URL(location.href));
  if(product?.detailsStatus==='deferred')revealOzonDetails();
  return product?{product:{...product,detailSource:'rendered'}}:{error:'DETAILS_MISSING'};
}

/** Watch the already-open card for lazy sections; no independent crawler or network calls. */
export function createOzonWatcher() {
  let stop = () => {};
  return {
    stop: () => stop(),
    watch(sessionId: string, initial: OzonProduct) {
      stop();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let stopped = false;
      let sending = false;
      let nextParseAt = 0;
      const MIN_PARSE_INTERVAL_MS = 2500;
      const sku = initial.sku;
      const fingerprint = ozonSnapshotFingerprint;
      let previous = fingerprint(initial);
      const schedule = () => {
        if (stopped || timer) return;
        // A busy React Ozon page can produce thousands of mutations per second.
        // Never reparse the full card more often than the bounded interval.
        const delay = Math.max(800, nextParseAt - Date.now());
        timer = setTimeout(() => { timer = undefined; void update(); }, delay);
      };
      const update = async () => {
        if (stopped || sending) return;
        if (ozonSku(location.href) !== sku) { stop(); return; }
        // Do not scan hidden tabs: resume on visibilitychange.
        if (document.visibilityState === 'hidden') return;
        nextParseAt = Date.now() + MIN_PARSE_INTERVAL_MS;
        const parsed = parseOzonProduct(document, new URL(location.href));
        if (!parsed) return;
        const product:OzonProduct={...parsed,detailSource:'rendered'};
        if (fingerprint(product) === previous) return;
        sending = true;
        try {
          const accepted = await browser.runtime.sendMessage({ type: 'fas/ozon-observed', sessionId, product });
          if(stopped)return;
          if (accepted === true) previous = fingerprint(product);
          else stop();
        } catch { if(!stopped)stop(); }
        finally { sending = false; if (!stopped) schedule(); }
      };
      const observer = new MutationObserver(schedule);
      observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-state'] });
      const changed = (changes: Record<string, { newValue?: unknown }>, area: string) => {
        if (area !== 'local' || !changes.ozonStateV4) return;
        const s = changes.ozonStateV4.newValue as { id?: string; active?: boolean; paused?:boolean } | undefined;
        if (!s?.active || s.paused || s.id !== sessionId) stop();
      };
      browser.storage.onChanged.addListener(changed);
      document.addEventListener('visibilitychange', schedule);
      stop = () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        observer.disconnect();
        browser.storage.onChanged.removeListener(changed);
        document.removeEventListener('visibilitychange', schedule);
      };
    },
  };
}
