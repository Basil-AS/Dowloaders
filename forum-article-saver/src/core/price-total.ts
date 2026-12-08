import type { CustomsSnapshot } from './customs';
export interface PriceInputs {
  price?:number|null; card?:number|null; coupon?:number|null; wallet?:number|null;
  currency?:string|null; dutyRub?:number|null; dutyApproximate?:boolean|null;
  customs?:CustomsSnapshot|null;
}
export type PaymentBasis='regular'|'card'|'coupon'|'wallet';
export type DutyBasis='marketplace'|'estimate'|'conditional'|'domestic'|'unknown';
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e10;
const rounded=(n:number)=>Math.round(n*100)/100;
/** A displayed conditional price is an alternative, not a coupon amount to
 * subtract again. Never combine mutually exclusive payment discounts. */
export function bestPayment(p:PriceInputs):{amount:number|null;basis:PaymentBasis|null}{
  let amount:number|null=null,basis:PaymentBasis|null=null;
  for(const [key,value] of [['regular',p.price],['card',p.card],['coupon',p.coupon],['wallet',p.wallet]] as const){
    if(valid(value)&&(amount===null||value<amount)){amount=value;basis=key;}
  }
  return {amount,basis};
}
/** Computed from one observation only: no current rates, no future offers,
 * no substitution of missing customs by zero, no double-counting. */
export function totalPricing(p:PriceInputs){
  const pay=bestPayment(p);
  let duty:number|null=null,dutyBasis:DutyBasis='unknown',approximate=false,lowerBound=false;
  if(p.currency==='RUB'){
    if(valid(p.dutyRub)){duty=p.dutyRub;dutyBasis='marketplace';approximate=p.dutyApproximate!==false;}
    else if(p.customs?.scope==='domestic'){duty=0;dutyBasis='domestic';}
    else if(p.customs?.estimate&&valid(p.customs.estimate.amountRub)){
      duty=p.customs.estimate.amountRub;
      dutyBasis=p.customs.scope==='unknown'?'conditional':'estimate';
      approximate=true;
      lowerBound=p.customs.estimate.lowerBound&&p.customs.priceRub===pay.amount;
    }
  }
  const total=pay.amount!=null&&duty!=null?rounded(pay.amount+duty):null;
  return {version:1,amount:pay.amount,paymentBasis:pay.basis,dutyRub:duty,dutyBasis,total,
    displayAmount:total??pay.amount,currency:p.currency??null,approximate,lowerBound,
    // Existing stored estimates may use the regular rather than the discounted
    // price. Preserve the observed basis, and do not claim a lower bound then.
    customsPriceRub:dutyBasis==='estimate'||dutyBasis==='conditional'?p.customs?.priceRub??null:null};
}
export type TotalPricing=ReturnType<typeof totalPricing>;
export function pricingText(p:TotalPricing,ru=true){
  const l=(r:string,e:string)=>ru?r:e;
  const money=(n:number|null)=>n==null?'—':n.toLocaleString(ru?'ru-RU':'en-GB',{maximumFractionDigits:2})+(p.currency==='RUB'?' ₽':p.currency?' '+p.currency:'');
  const label=p.total==null?l('Цена без подтверждённой пошлины','Price before unconfirmed duty'):p.dutyBasis==='conditional'?l('Итого при ввозе','Total if imported'):l('Итого без доставки','Total excluding shipping');
  const amount=(p.total!=null?(p.lowerBound?l('от ','from '):p.approximate?'≈ ':''):'')+money(p.displayAmount);
  const payment=p.paymentBasis==='card'?l('По карте Ozon','Ozon Card'):p.paymentBasis==='coupon'?l('С купоном','With coupon'):p.paymentBasis==='wallet'?l('WB Кошелёк','WB Wallet'):l('Обычная оплата','Regular payment');
  const duty=p.dutyBasis==='unknown'?l('Пошлина не подтверждена','Duty not confirmed'):p.dutyBasis==='domestic'?l('Без ввозной пошлины','No import duty'):l('Пошлина ','Duty ')+(p.approximate?'≈ ':'')+money(p.dutyRub)+(p.dutyBasis==='marketplace'?l(' (площадка)',' (marketplace)'):l(' (расчёт)',' (estimate)'));
  const basis=p.customsPriceRub!=null&&p.customsPriceRub!==p.amount?l(' · база оценки ',' · estimate basis ')+money(p.customsPriceRub):'';
  return {label,amount,payment,duty:duty+basis};
}
export function comparablePricing(a:TotalPricing,b:TotalPricing){
  return a.currency!=null&&a.currency===b.currency&&a.paymentBasis===b.paymentBasis&&a.dutyBasis===b.dutyBasis&&a.approximate===b.approximate&&a.lowerBound===b.lowerBound;
}
