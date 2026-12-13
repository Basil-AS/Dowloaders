import { browser } from 'wxt/browser';
import {RateLimitError,parseRetryAfter} from './http';
import { ozonSku, parseOzonProduct, type OzonProduct } from './ozon';
import { safeOzonListingUrl, ozonListingType, scanOzonListing, OzonListingBuffer } from './ozon-listing';
import { DEFAULT_SETTINGS, loadSettings } from './settings';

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
  let stop = () => {};
  return {
    stop: () => stop(),
    watch(sessionId: string) {
      stop();
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let retryTimer: ReturnType<typeof setInterval> | undefined;
      let scanning = false;
      let previousSource = safeOzonListingUrl(location.href);
      let buffer = new OzonListingBuffer();
      const schedule = () => {
        // The source tab may be behind the extension popup or another Ozon tab.
        // Discover only already-rendered results even when the tab is hidden.
        if (stopped || timer) return;
        timer = setTimeout(() => { timer = undefined; void scan(); }, 300);
      };
      const scan = async () => {
        if (stopped || scanning) return;
        const initialUrl = safeOzonListingUrl(location.href);
        if (!initialUrl) { stop(); return; }
        if (previousSource !== initialUrl) { buffer = new OzonListingBuffer(); previousSource = initialUrl; }
        scanning = true;
        try {
          const batchSize = (await loadSettings().catch(() => DEFAULT_SETTINGS)).ozon.batchSize;
          if(stopped || safeOzonListingUrl(location.href)!==initialUrl)return;
          const result = scanOzonListing(document, new URL(initialUrl), 10000, buffer.known());
          buffer.observe(result.candidates);
          const candidates = buffer.batch(batchSize);
          // Send an explicit heartbeat even when the page has no recognizable results.
          // This distinguishes an empty/changed Ozon layout from a stalled extension.
          await browser.runtime.sendMessage({ type: 'fas/ozon-listing-scan-status', sessionId, sourceUrl: initialUrl,
            foundResults: result.foundResults, candidateCount: buffer.size, hasCandidates: candidates.length > 0 }).catch(() => {});
          if (stopped||!candidates.length||safeOzonListingUrl(location.href)!==initialUrl) return;
          const accepted = await browser.runtime.sendMessage({
            type: 'fas/ozon-listing-candidates', sessionId, sourceUrl: initialUrl, candidates,
          }) as { ok?: boolean; acceptedSkus?: string[] } | undefined;
          if(stopped)return;
          if (!accepted?.ok) return;
          // The background deduplicates by session/SKU; do not resend while the
          // main page mutates or the user scrolls inside the same listing.
          const submitted=new Set(candidates.map(c=>c.sku));
          const acceptedSkus=(accepted.acceptedSkus??[]).filter(sku=>submitted.has(sku));
          buffer.acknowledge(acceptedSkus);
          if(acceptedSkus.length&&buffer.waiting)schedule();
        } catch { /* The browser may suspend the service worker; later mutations retry. */ }
        finally { scanning = false; }
      };
      const observer = new MutationObserver(schedule);
      observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter:['href','data-widget','data-index'] });
      const changed = (changes: Record<string, { newValue?: unknown }>, area: string) => {
        if (area !== 'local' || !changes.ozonSession) return;
        const s = changes.ozonSession.newValue as { id?: string; active?: boolean; paused?:boolean; listingEnabled?: boolean } | undefined;
        if (!s?.active || s.paused || !s.listingEnabled || s.id !== sessionId) stop();
      };
      browser.storage.onChanged.addListener(changed);
      document.addEventListener('visibilitychange', schedule);
      // Retry rejected batches when the bounded background queue has drained,
      // even if Ozon did not mutate the DOM or the user stopped scrolling.
      retryTimer = setInterval(schedule, 2500);
      // Search results can append more cards only after a scroll.
      window.addEventListener('scroll', schedule, { passive: true });
      stop = () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        if (retryTimer) clearInterval(retryTimer);
        observer.disconnect();
        browser.storage.onChanged.removeListener(changed);
        document.removeEventListener('visibilitychange', schedule);
        window.removeEventListener('scroll', schedule);
      };
      schedule();
    },
  };
}
