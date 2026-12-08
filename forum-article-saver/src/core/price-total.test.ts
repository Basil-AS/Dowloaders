import { it,expect } from 'vitest';
import { bestPayment,totalPricing,comparablePricing,pricingText } from './price-total';
import { RU_CUSTOMS_RULES } from './customs';
it('uses a displayed alternative price, never stacks discounts or adds both duties',()=>{
  const v=totalPricing({currency:'RUB',price:49969,wallet:48969,coupon:49500,dutyRub:5486,dutyApproximate:true});
  expect(v).toMatchObject({amount:48969,paymentBasis:'wallet',total:54455,dutyBasis:'marketplace',approximate:true});
  expect(bestPayment({price:100,card:100,coupon:110})).toEqual({amount:100,basis:'regular'});
  expect(bestPayment({price:100,coupon:-1})).toEqual({amount:100,basis:'regular'});
  expect(totalPricing({currency:'RUB',price:100,dutyRub:0}).total).toBe(100);
});
it('does not imply unknown customs are free; preserves historical estimate and conditional scope',()=>{
  const missing=totalPricing({price:100,currency:'RUB'});
  expect(missing).toMatchObject({total:null,displayAmount:100,dutyBasis:'unknown'});
  expect(pricingText(missing).label).toContain('без подтверждённой');
  const customs={scope:'unknown' as const,priceRub:30000,weight:null,rate:null,estimate:{amountRub:2189,lowerBound:true,feeRub:null,dutyEur:null,rulesVersion:RU_CUSTOMS_RULES.version}};
  const estimate=totalPricing({currency:'RUB',price:30000,customs});
  expect(estimate).toMatchObject({total:32189,dutyBasis:'conditional',lowerBound:true});
  expect(totalPricing({currency:'RUB',price:30000,customs,dutyRub:2000}).total).toBe(32000);
  expect(totalPricing({currency:'USD',price:100,dutyRub:2000}).total).toBeNull();
  expect(comparablePricing(missing,estimate)).toBe(false);
  expect(comparablePricing(missing,totalPricing({currency:'RUB',price:90}))).toBe(true);
});
