/** Public product-page customs quote and a separate, optional RU estimator.
 * The Ozon-displayed amount is preferred; calculations are not a checkout quote.
 * Nothing is fetched from a user's account or sent to external APIs.
 */
export interface OzonCustomsPayment {
  /** Surcharge shown on the current Ozon product page, in RUB. */
  amountRub: number;
  approximate: boolean;
  displayedText: string;
  detailsUrl: string | null;
  source: 'ozon-product-page';
}

// Compatibility exports for existing integrations and tests.
export { RU_CUSTOMS_RULES, estimateRuCustomsPayment, type RuCustomsEstimate } from './customs';

const clean = (s: string) => s.replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/\s+/g, ' ').trim();

/** A dedicated public widget and matching product_id are required.
 * Never scan the whole page or capture cookies, session URLs or unrelated prices.
 */
export function extractOzonCustomsPayment(doc: Document, pageUrl: URL): OzonCustomsPayment | null {
  if (pageUrl.protocol !== 'https:' ||
      !(pageUrl.hostname === 'ozon.ru' || pageUrl.hostname.endsWith('.ozon.ru'))) return null;
  const sku = pageUrl.pathname.match(/^\/product\/(?:[^/]+-)?(\d+)\/?$/)?.[1];
  if (!sku) return null;
  for (const widget of doc.querySelectorAll('[data-widget="webIconWithText"]')) {
    const link = widget.querySelector('a[href*="/modal/customs-duty"]');
    let detailsUrl: string | null = null;
    if (link) {
      let target: URL;
      try { target = new URL(link.getAttribute('href') ?? '', pageUrl); }
      catch { continue; }
      if (target.protocol !== 'https:' ||
          !(target.hostname === 'ozon.ru' || target.hostname.endsWith('.ozon.ru')) ||
          target.pathname !== '/modal/customs-duty' ||
          target.searchParams.get('product_id') !== sku) continue;
      // Construct, don't retain the original href (which could carry session parameters).
      detailsUrl = new URL('/modal/customs-duty?product_id=' + sku, pageUrl.origin).href;
    }
    const value = clean(widget.textContent ?? '');
    const found = value.match(/([~≈]\s*)?(\d[\d\s.,]*)\s*₽\s*доплата\s+за\s+таможенный\s+плат[её]ж/i);
    if (!found) continue;
    const num = found[2]!.replace(/\s+/g, '');
    if (!/^\d{1,9}$/.test(num)) continue;
    const amountRub = Number(num);
    if (!Number.isSafeInteger(amountRub)) continue;
    return {
      amountRub, approximate: !!found[1], displayedText: clean(found[0]),
      detailsUrl, source: 'ozon-product-page',
    };
  }
  return null;
}
