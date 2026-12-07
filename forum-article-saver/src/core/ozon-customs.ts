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

export const RU_CUSTOMS_RULES = {
  country: 'RU',
  valueLimitEur: 200,
  weightLimitKg: 31,
  excessValueRate: 0.15,
  excessWeightEurPerKg: 2,
  customsFeeRub: 689,
  checkedAt: '2026-12-07',
  sourceUrl: 'https://docs.ozon.ru/common/ozon-global/customs/?country=RU',
} as const;

export interface RuCustomsEstimate {
  declaredValueEur: number;
  excessValueEur: number;
  valueDutyEur: number;
  weightDutyEur: number | null;
  /** Null if parcel gross weight is unknown: a full amount cannot be confirmed. */
  dutyEur: number | null;
  /** Includes customs processing fee only when a duty is payable. */
  feeRub: number | null;
  /** Lower bound from the price alone; not a full customs quote. */
  valueOnlyRub: number;
  totalRub: number | null;
  euroToRub: number;
}

/** Do not confuse a product's listed price with the declared value of an entire parcel. */
export function estimateRuCustomsPayment(
  declaredValueRub: number,
  euroToRub: number,
  parcelGrossWeightKg?: number | null,
): RuCustomsEstimate | null {
  if (!Number.isFinite(declaredValueRub) || declaredValueRub < 0 || declaredValueRub > 1e10 ||
      !Number.isFinite(euroToRub) || euroToRub <= 0 || euroToRub > 10000 ||
      (parcelGrossWeightKg != null &&
        (!Number.isFinite(parcelGrossWeightKg) || parcelGrossWeightKg < 0 || parcelGrossWeightKg > 100000))) return null;

  const rules = RU_CUSTOMS_RULES;
  const declaredValueEur = declaredValueRub / euroToRub;
  const excessValueEur = Math.max(0, declaredValueEur - rules.valueLimitEur);
  const valueDutyEur = excessValueEur * rules.excessValueRate;
  const weightDutyEur = parcelGrossWeightKg == null ? null :
    Math.max(0, parcelGrossWeightKg - rules.weightLimitKg) * rules.excessWeightEurPerKg;
  const dutyEur = weightDutyEur == null ? null : Math.max(valueDutyEur, weightDutyEur);
  const feeRub = dutyEur == null ? null : dutyEur > 0 ? rules.customsFeeRub : 0;
  return {
    declaredValueEur, excessValueEur, valueDutyEur, weightDutyEur,
    dutyEur, feeRub,
    valueOnlyRub: Math.round(valueDutyEur * euroToRub + (valueDutyEur > 0 ? rules.customsFeeRub : 0)),
    totalRub: dutyEur == null ? null : Math.round(dutyEur * euroToRub + (feeRub ?? 0)),
    euroToRub,
  };
}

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
