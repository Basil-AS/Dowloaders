import type { AliProduct } from './aliexpress';
import type { OzonProduct } from './ozon';

/** One versioned estimate for personal-use parcels to Russia; never a checkout quote. */
export const RU_CUSTOMS_RULES = {
  country: 'RU',
  valueLimitEur: 200,
  weightLimitKg: 31,
  excessValueRate: 0.15,
  excessWeightEurPerKg: 2,
  customsFeeRub: 689,
  checkedAt: '2026-12-08',
  version: 'ru-personal-parcel-2026-12-08',
  reviewBefore: '2027-01-01',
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

export type CustomsWeight = { kg: number; kind: 'gross' | 'product'; label: string };
export type CustomsScope = 'international' | 'unknown' | 'domestic';
export interface CustomsRate {
  rubPerEur: number;
  effectiveDate: string;
  requestDate: string;
  fetchedAt: number;
  source: 'cbr';
}
export const CBR_HOST = 'https://www.cbr.ru/*';
export const CBR_DAILY = 'https://www.cbr.ru/scripts/XML_daily.asp';

export function moscowDate(at = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone:'Europe/Moscow', year:'numeric', month:'2-digit', day:'2-digit',
  }).formatToParts(new Date(at));
  const get = (kind: string) => parts.find(p => p.type === kind)?.value;
  return get('year') + '-' + get('month') + '-' + get('day');
}
function validDate(value: string) {
  const at = Date.parse(value + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(at) &&
    new Date(at).toISOString().slice(0,10) === value;
}
export function validRate(rate: CustomsRate | null | undefined, date: string): rate is CustomsRate {
  return !!rate && rate.source === 'cbr' && rate.requestDate === date && validDate(date) &&
    validDate(rate.effectiveDate) && rate.effectiveDate <= date &&
    Date.parse(date) - Date.parse(rate.effectiveDate) <= 16 * 86400000 &&
    Number.isFinite(rate.rubPerEur) && rate.rubPerEur > 0 && rate.rubPerEur <= 10000 &&
    Number.isFinite(rate.fetchedAt);
}

/** CBR XML is small and may be Windows-1251. Only ASCII EUR fields are read;
 * no remote markup is inserted into a document, including in an MV3 worker. */
export function parseCbrRate(xml: string, requestDate: string, fetchedAt = Date.now()): CustomsRate | null {
  if (xml.length > 256000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) return null;
  const date = xml.match(/<ValCurs\b[^>]*\bDate=["'](\d{2})\.(\d{2})\.(\d{4})["']/i);
  if (!date) return null;
  const effectiveDate = date[3] + '-' + date[2] + '-' + date[1];
  const values = Array.from(xml.matchAll(/<Valute\b[^>]*>([\s\S]*?)<\/Valute>/gi))
    .map(m => m[1]!).filter(s => /<CharCode>\s*EUR\s*<\/CharCode>/i.test(s));
  if (values.length !== 1) return null;
  const nominal = values[0]!.match(/<Nominal>\s*(\d+)\s*<\/Nominal>/i)?.[1];
  const value = values[0]!.match(/<Value>\s*(\d+(?:[,.]\d+)?)\s*<\/Value>/i)?.[1];
  if (!nominal || !value || Number(nominal) <= 0) return null;
  const rate: CustomsRate = {rubPerEur:Number(value.replace(',','.')) / Number(nominal),
    effectiveDate,requestDate,fetchedAt,source:'cbr'};
  return validRate(rate,requestDate) ? rate : null;
}

type Characteristic = {name:string; values?:string[]; value?:string};
const unit = '(кг|kg|г|гр\\.?|g|грамм(?:а|ов)?|килограмм(?:а|ов)?)';
const unitTail = new RegExp('\\s*(?:[,:(]\\s*' + unit + '\\s*\\)?|\\s+' + unit + ')\\s*$', 'i');
const quantity = new RegExp('^(\\d+(?:[.,]\\d+)?)\\s*(?:' + unit + ')?
const grams = /^(?:г|гр\.?|g|грамм(?:а|ов)?)$/i;
const normalize = (s:string) => s.replace(/[\u00a0\u202f\u2009]/g,' ').replace(/\s+/g,' ').trim();
/** Only named product characteristics, never arbitrary page text, dimensions or variant capacities. */
export function customsWeight(specs: readonly Characteristic[] = []): CustomsWeight | null {
  const weights: CustomsWeight[] = [];
  for (const spec of specs) {
    if (typeof spec.name !== 'string') continue;
    const label = normalize(spec.name);
    const suffix = label.match(unitTail);
    const labelUnit = suffix?.[1] ?? suffix?.[2];
    const name = label.replace(unitTail,'').trim();
    const kind = /^(?:вес (?:посылки|брутто|с упаковкой|в упаковке|упаковки товара|товара с упаковкой|товара в упаковке)|масса (?:брутто|посылки|с упаковкой|в упаковке)|gross weight|package weight|shipping weight|weight with packaging)$/i.test(name)
      ? 'gross' : /^(?:вес(?: товара| нетто)?|масса(?: товара| нетто)?|net weight|item weight|product weight|weight)$/i.test(name) ? 'product' : null;
    if (!kind) continue;
    for (const value of spec.values ?? (spec.value == null ? [] : [spec.value])) {
      if (typeof value !== 'string') continue;
      const match = normalize(value).match(quantity);
      const valueUnit = match?.[2];
      if (!match || (!valueUnit && !labelUnit) || (valueUnit && labelUnit && grams.test(valueUnit) !== grams.test(labelUnit))) continue;
      const kg = Number(match[1]!.replace(',','.')) / (grams.test(valueUnit ?? labelUnit ?? '') ? 1000 : 1);
      if (Number.isFinite(kg) && kg > 0 && kg <= 100000) weights.push({kg,kind,label});
    }
  }
  for (const kind of ['gross','product'] as const) {
    const matches = weights.filter(w => w.kind === kind);
    if (matches.length) return matches.every(w => Math.abs(w.kg - matches[0]!.kg) < 1e-8) ? matches[0]! : null;
  }
  return null;
}

export function customsInput(p: OzonProduct | AliProduct) {
  const ali = 'skuId' in p ? p : null;
  const ozon = 'cardPrice' in p ? p : null;
  const quoteRub = ozon?.customsPayment?.amountRub ?? ali?.customsPayment ?? null;
  const quoteApproximate = ozon?.customsPayment?.approximate ?? ali?.customsApproximate ?? null;
  const origin = ali?.selectedOptions?.find(s => /^(?:отправка из|откуда отправка|страна отправления|ships from|ship from)$/i.test(s.name.trim()))?.value?.trim();
  const scope: CustomsScope = quoteRub != null || ozon?.globalDelivery === true ? 'international'
    : origin && /^(?:россия|рф|russia|russian federation|ru)$/i.test(origin) ? 'domestic'
    : origin && /^(?:китай|china|cn|турция|turkey|tr|hong kong|гонконг|hk|казахстан|kazakhstan|kz|оаэ|uae|united arab emirates)$/i.test(origin) ? 'international'
    : 'unknown';
  return {
    priceRub: p.currency === 'RUB' && Number.isFinite(p.price) && p.price! >= 0 ? p.price : null,
    weight: customsWeight(p.characteristics),
    scope, quoteRub, quoteApproximate,
    // Ozon domestic/unknown cards are not treated as imports. AliExpress unknown origin is conditional.
    automatic: scope === 'international' || (!!ali && scope === 'unknown'),
  };
}
export type CustomsInput = ReturnType<typeof customsInput>;
export function customsEstimate(input: CustomsInput, rate: CustomsRate | null) {
  // Do not silently use the old regime after the planned e-commerce transition.
  if (!rate || !validRate(rate,rate.requestDate) || rate.requestDate >= RU_CUSTOMS_RULES.reviewBefore || input.priceRub == null) return null;
  const result = estimateRuCustomsPayment(input.priceRub,rate.rubPerEur,input.weight?.kg);
  if (!result) return null;
  return { amountRub:result.totalRub ?? result.valueOnlyRub, lowerBound:input.weight?.kind !== 'gross',
    feeRub:result.feeRub, dutyEur:result.dutyEur, rulesVersion:RU_CUSTOMS_RULES.version };
}
export function customsSnapshot(input: CustomsInput, rate: CustomsRate | null) {
  return { priceRub:input.priceRub, weight:input.weight, scope:input.scope,
    rate:input.automatic ? rate : null,
    estimate:input.automatic ? customsEstimate(input,rate) : null };
}
export type CustomsSnapshot = ReturnType<typeof customsSnapshot>;
, 'i');
const grams = /^(?:г|гр\.?|g|грамм(?:а|ов)?)$/i;
const normalize = (s:string) => s.replace(/[\u00a0\u202f\u2009]/g,' ').replace(/\s+/g,' ').trim();
/** Only named product characteristics, never arbitrary page text, dimensions or variant capacities. */
export function customsWeight(specs: readonly Characteristic[] = []): CustomsWeight | null {
  const weights: CustomsWeight[] = [];
  for (const spec of specs) {
    if (typeof spec.name !== 'string') continue;
    const label = normalize(spec.name);
    const suffix = label.match(unitTail);
    const labelUnit = suffix?.[1] ?? suffix?.[2];
    const name = label.replace(unitTail,'').trim();
    const kind = /^(?:вес (?:посылки|брутто|с упаковкой|в упаковке|упаковки товара|товара с упаковкой|товара в упаковке)|масса (?:брутто|посылки|с упаковкой|в упаковке)|gross weight|package weight|shipping weight|weight with packaging)$/i.test(name)
      ? 'gross' : /^(?:вес(?: товара| нетто)?|масса(?: товара| нетто)?|net weight|item weight|product weight|weight)$/i.test(name) ? 'product' : null;
    if (!kind) continue;
    for (const value of spec.values ?? (spec.value == null ? [] : [spec.value])) {
      if (typeof value !== 'string') continue;
      const match = normalize(value).match(quantity);
      const valueUnit = match?.[2];
      if (!match || (!valueUnit && !labelUnit) || (valueUnit && labelUnit && grams.test(valueUnit) !== grams.test(labelUnit))) continue;
      const kg = Number(match[1]!.replace(',','.')) / (grams.test(valueUnit ?? labelUnit ?? '') ? 1000 : 1);
      if (Number.isFinite(kg) && kg > 0 && kg <= 100000) weights.push({kg,kind,label});
    }
  }
  for (const kind of ['gross','product'] as const) {
    const matches = weights.filter(w => w.kind === kind);
    if (matches.length) return matches.every(w => Math.abs(w.kg - matches[0]!.kg) < 1e-8) ? matches[0]! : null;
  }
  return null;
}

export function customsInput(p: OzonProduct | AliProduct) {
  const ali = 'skuId' in p ? p : null;
  const ozon = 'cardPrice' in p ? p : null;
  const quoteRub = ozon?.customsPayment?.amountRub ?? ali?.customsPayment ?? null;
  const quoteApproximate = ozon?.customsPayment?.approximate ?? ali?.customsApproximate ?? null;
  const origin = ali?.selectedOptions?.find(s => /^(?:отправка из|откуда отправка|страна отправления|ships from|ship from)$/i.test(s.name.trim()))?.value?.trim();
  const scope: CustomsScope = quoteRub != null || ozon?.globalDelivery === true ? 'international'
    : origin && /^(?:россия|рф|russia|russian federation|ru)$/i.test(origin) ? 'domestic'
    : origin && /^(?:китай|china|cn|турция|turkey|tr|hong kong|гонконг|hk|казахстан|kazakhstan|kz|оаэ|uae|united arab emirates)$/i.test(origin) ? 'international'
    : 'unknown';
  return {
    priceRub: p.currency === 'RUB' && Number.isFinite(p.price) && p.price! >= 0 ? p.price : null,
    weight: customsWeight(p.characteristics),
    scope, quoteRub, quoteApproximate,
    // Ozon domestic/unknown cards are not treated as imports. AliExpress unknown origin is conditional.
    automatic: scope === 'international' || (!!ali && scope === 'unknown'),
  };
}
export type CustomsInput = ReturnType<typeof customsInput>;
export function customsEstimate(input: CustomsInput, rate: CustomsRate | null) {
  // Do not silently use the old regime after the planned e-commerce transition.
  if (!rate || !validRate(rate,rate.requestDate) || rate.requestDate >= RU_CUSTOMS_RULES.reviewBefore || input.priceRub == null) return null;
  const result = estimateRuCustomsPayment(input.priceRub,rate.rubPerEur,input.weight?.kg);
  if (!result) return null;
  return { amountRub:result.totalRub ?? result.valueOnlyRub, lowerBound:input.weight?.kind !== 'gross',
    feeRub:result.feeRub, dutyEur:result.dutyEur, rulesVersion:RU_CUSTOMS_RULES.version };
}
export function customsSnapshot(input: CustomsInput, rate: CustomsRate | null) {
  return { priceRub:input.priceRub, weight:input.weight, scope:input.scope,
    rate:input.automatic ? rate : null,
    estimate:input.automatic ? customsEstimate(input,rate) : null };
}
export type CustomsSnapshot = ReturnType<typeof customsSnapshot>;
