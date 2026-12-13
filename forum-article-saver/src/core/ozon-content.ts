import { exportRate } from './customs-export-rate';
import { browser } from 'wxt/browser';
import { formatOzonProducts, ozonSku, parseOzonProduct, type OzonFormat, type OzonProduct } from './ozon';

export async function waitForOzonProduct(): Promise<OzonProduct | null> {
  const sku = ozonSku(location.href);
  if (!sku) return null;
  let latest: OzonProduct | null = null;
  for (let i = 0; i < 16; i++) {
    if (ozonSku(location.href) !== sku) return null;
    latest = parseOzonProduct(document, new URL(location.href));
    if (latest && (latest.cardPrice !== null || latest.available === false)) return latest;
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  return ozonSku(location.href) === sku ? latest : null;
}

export async function copyOzonProduct(format: OzonFormat): Promise<{ ok: boolean; error?: string }> {
  try {
    const product = await waitForOzonProduct();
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

export function revealOzonDetails(): boolean {
  if (!ozonSku(location.href)) return false;
  const target = document.querySelector('[id^="section-description"], [data-widget="paginator"]');
  if (!target) return false;
  target.scrollIntoView({ block: 'center', behavior: 'auto' });
  return true;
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
      const fingerprint = (p: OzonProduct) => JSON.stringify({ ...p, capturedAt: '' });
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
        const product = parseOzonProduct(document, new URL(location.href));
        if (!product || fingerprint(product) === previous) return;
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
        if (area !== 'local' || !changes.ozonSession) return;
        const s = changes.ozonSession.newValue as { id?: string; active?: boolean; paused?:boolean } | undefined;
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
