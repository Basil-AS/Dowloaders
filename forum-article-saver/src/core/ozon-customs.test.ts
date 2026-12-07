import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { estimateRuCustomsPayment, extractOzonCustomsPayment, RU_CUSTOMS_RULES } from './ozon-customs';

function page(sku: string, value: string, href = '/modal/customs-duty?product_id=' + sku) {
  const doc = new Window().document as unknown as Document;
  const widget = doc.createElement('div');
  widget.setAttribute('data-widget', 'webIconWithText');
  const link = doc.createElement('a');
  link.setAttribute('href', href);
  const label = doc.createElement('span');
  label.textContent = value;
  link.append(label); widget.append(link); doc.body.append(widget);
  return { doc, url: new URL('https://www.ozon.ru/product/sample-' + sku + '/?at=PRIVATE_TOKEN') };
}

describe('Ozon public customs surcharge from actual product-page widget shape', () => {
  it.each([
    ['4079647882', '~4\u202f132\u202f₽ доплата за\u00a0таможенный\u00a0платёж', 4132],
    ['5987907020', '~14\u202f536\u202f₽ доплата за\u00a0таможенный\u00a0платёж', 14536],
    ['5792594173', '~16\u202f878\u202f₽ доплата за\u00a0таможенный\u00a0платёж', 16878],
  ])('reads displayed quote for product %s without inferring an exchange rate', (sku, text, amount) => {
    const {doc,url} = page(sku,text);
    const customs = extractOzonCustomsPayment(doc,url);
    expect(customs).toEqual({
      amountRub: amount, displayedText:text.replace(/[\u00a0\u2009\u202f]/g,' ').replace(/\s+/g,' ').trim(),
      approximate:true, detailsUrl:'https://www.ozon.ru/modal/customs-duty?product_id=' + sku,
      source:'ozon-product-page',
    });
    expect(JSON.stringify(customs)).not.toContain('PRIVATE_TOKEN');
  });

  it('rejects stale SPA widget belonging to a different product', () => {
    const {doc,url} = page('4079647882','~4 132 ₽ доплата за таможенный платёж',
      '/modal/customs-duty?product_id=9999999999');
    expect(extractOzonCustomsPayment(doc,url)).toBeNull();
  });
  it('rejects foreign URL, and never saves arbitrary query values', () => {
    const {doc,url} = page('4079647882','~4 132 ₽ доплата за таможенный платёж',
      'https://other.invalid/modal/customs-duty?product_id=4079647882');
    expect(extractOzonCustomsPayment(doc,url)).toBeNull();
    const clean = page('4079647882','~4 132 ₽ доплата за таможенный платёж',
      '/modal/customs-duty?product_id=4079647882&token=PRIVATE_TOKEN');
    expect(extractOzonCustomsPayment(clean.doc, clean.url)?.detailsUrl).toBe(
      'https://www.ozon.ru/modal/customs-duty?product_id=4079647882'
    );
  });
  it('does not infer charges from unrelated prices, recommendations or absent customs widget', () => {
    const doc = new Window().document as unknown as Document;
    doc.body.innerHTML='<span>~4 132 ₽ доплата за таможенный платёж</span>';
    expect(extractOzonCustomsPayment(doc,new URL('https://www.ozon.ru/product/sample-4079647882/'))).toBeNull();
    expect(extractOzonCustomsPayment(doc,new URL('https://www.ozon.ru/category/sample/'))).toBeNull();
  });
});

describe('RU parcel customs estimator: illustrative calculations, not Ozon quote', () => {
  it('matches the 200 EUR and 31kg thresholds with 15%/2 EUR rules and fee', () => {
    expect(RU_CUSTOMS_RULES.valueLimitEur).toBe(200);
    expect(estimateRuCustomsPayment(30000,100,31)).toMatchObject({
      declaredValueEur:300, excessValueEur:100, valueDutyEur:15,
      weightDutyEur:0, dutyEur:15, feeRub:689, totalRub:2189,
    });
    expect(estimateRuCustomsPayment(10000,100,35)).toMatchObject({
      valueDutyEur:0,weightDutyEur:8,dutyEur:8,feeRub:689,totalRub:1489,
    });
    expect(estimateRuCustomsPayment(21000,100,40)).toMatchObject({
      valueDutyEur:1.5,weightDutyEur:18,dutyEur:18,feeRub:689,totalRub:2489,
    });
    expect(estimateRuCustomsPayment(10000,100,30)).toMatchObject({
      dutyEur:0,feeRub:0,totalRub:0,
    });
  });
  it('never presents a full total without parcel gross weight', () => {
    expect(estimateRuCustomsPayment(30000,100,null)).toMatchObject({
      valueOnlyRub:2189,dutyEur:null,feeRub:null,totalRub:null,
    });
  });
  it('rejects malformed or unsafe exchange rates and weights', () => {
    expect(estimateRuCustomsPayment(30000,0,20)).toBeNull();
    expect(estimateRuCustomsPayment(30000,Number.NaN,20)).toBeNull();
    expect(estimateRuCustomsPayment(-1,100,20)).toBeNull();
    expect(estimateRuCustomsPayment(30000,100,-1)).toBeNull();
  });
});
