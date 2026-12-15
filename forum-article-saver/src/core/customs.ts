import { bestPayment,totalPricing } from './price-total';
import type { WbProduct } from './wildberries';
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
  /** Official CBR rate redistributed by a third-party JSON mirror. */
  provider?: 'cbr-xml-daily';
}
export {CBR_HOST,CBR_DAILY,CBR_MIRROR,moscowDate} from './exchange-rates';
import {parseExchangeXml,parseExchangeMirror,validRateDate,type ExchangeRates,moscowDate} from './exchange-rates';
export function validRate(rate: CustomsRate | null | undefined, date: string): rate is CustomsRate {
  return !!rate && rate.source === 'cbr' && (rate.provider===undefined||rate.provider==='cbr-xml-daily') && rate.requestDate === date && validRateDate(date) &&
    validRateDate(rate.effectiveDate) && rate.effectiveDate <= date &&
    Date.parse(date) - Date.parse(rate.effectiveDate) <= 16 * 86400000 &&
    Number.isFinite(rate.rubPerEur) && rate.rubPerEur > 0 && rate.rubPerEur <= 10000 &&
    Number.isFinite(rate.fetchedAt);
}
/** Keep the historic customs snapshot schema; the full FX table is UI/cache only. */
export function customsRateFromTable(table:ExchangeRates|null):CustomsRate|null{
  if(!table||table.source!=='cbr'||table.cached)return null;
  const rate:CustomsRate={rubPerEur:table.rates.EUR??0,effectiveDate:table.effectiveDate,requestDate:table.requestDate,fetchedAt:table.fetchedAt,source:'cbr',...(table.provider?{provider:table.provider}:{})};
  return validRate(rate,table.requestDate)?rate:null;
}
export function parseCbrRate(xml:string,requestDate:string,fetchedAt=Date.now()):CustomsRate|null{
  return customsRateFromTable(parseExchangeXml(xml,requestDate,fetchedAt));
}
export function parseCbrMirrorRate(raw:string,requestDate:string,fetchedAt=Date.now()):CustomsRate|null{
  return customsRateFromTable(parseExchangeMirror(raw,requestDate,fetchedAt));
}

type Characteristic = {name:string; values?:string[]; value?:string};
const unit = '(кг|kg|г|гр\\.?|g|грамм(?:а|ов)?|килограмм(?:а|ов)?)';
const unitTail = new RegExp('\\s*(?:[,:(]\\s*' + unit + '\\s*\\)?|\\s+' + unit + ')\\s*$', 'i');
const quantity = new RegExp('^(\\d+(?:[.,]\\d+)?)\\s*(?:' + unit + ')?$', 'i');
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

export function customsInput(p: OzonProduct | AliProduct | WbProduct) {
  const ali = 'skuId' in p ? p : null;
  const ozon = 'cardPrice' in p ? p : null;
  const wb='walletPrice' in p?p:null;
  const quoteRub = ozon?.customsPayment?.amountRub ?? ali?.customsPayment ?? wb?.customsPayment ?? null;
  const quoteApproximate = ozon?.customsPayment?.approximate ?? ali?.customsApproximate ?? wb?.customsApproximate ?? null;
  const origin = ali?.selectedOptions?.find(s => /^(?:отправка из|откуда отправка|страна отправления|ships from|ship from)$/i.test(s.name.trim()))?.value?.trim();
  const scope: CustomsScope = quoteRub != null || ozon?.globalDelivery === true ? 'international'
    : origin && /^(?:россия|рф|russia|russian federation|ru)$/i.test(origin) ? 'domestic'
    : origin && /^(?:китай|china|cn|турция|turkey|tr|hong kong|гонконг|hk|оаэ|uae|united arab emirates)$/i.test(origin) ? 'international'
    : ozon?.globalDelivery===false ? 'domestic' : 'unknown';
  const payment=bestPayment({price:p.price,card:ozon?.cardPrice,coupon:ali?.couponPrice,wallet:wb?.walletPrice});
  return {
    // A card/wallet discount need not reduce the declared customs value.
    // Use the ordinary price as a proxy where available, not an assumed
    // discount to the declared value. The final displayed payment uses the
    // best observed price plus the separately determined surcharge.
    priceRub:p.currency==='RUB'?(typeof p.price==='number'&&Number.isFinite(p.price)&&p.price>=0?p.price:payment.amount):null,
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

/** Product exports and popup use the exact same price choice as history.
 * A listing preview is not a confirmed product price. */
export function productPricing(p:OzonProduct|AliProduct|WbProduct,rate:CustomsRate|null=null,snapshot?:CustomsSnapshot|null){
  const input=customsInput(p);
  const isListing='source' in p&&p.source==='listing';
  const stamp='capturedAt' in p?p.capturedAt:p.observedAt;
  const at=Date.parse(stamp??'');
  const datedRate=rate&&Number.isFinite(at)&&rate.requestDate===moscowDate(at)?rate:null;
  const c=snapshot??customsSnapshot(input,datedRate);
  return totalPricing({price:p.price,currency:p.currency,card:'cardPrice' in p?p.cardPrice:null,
    coupon:'couponPrice' in p?p.couponPrice:null,wallet:'walletPrice' in p?p.walletPrice:null,
    dutyRub:isListing?null:input.quoteRub,dutyApproximate:input.quoteApproximate,customs:isListing?null:c});
}
