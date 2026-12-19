// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {retailJsonSpec} from './retail-json-export';
import {renderRetailExport} from './retail-export';
import {moscowDate,type ExchangeRates} from './exchange-rates';
import {buildJsonCollectionBlob,formatJsonCollection} from './json-collection';
import type {UaePageCapture,UaeProduct} from './uae-marketplaces';
import type {UaeSession} from './uae-session-model';
const product:UaeProduct={sku:'9007199254740993',name:'Example',url:'https://example.test/product/1',price:100,currency:'AED',originalPrice:null,availability:null,brand:null,description:null,image:null,rating:null,reviewCount:null,specifications:{},source:'product'};
const page:UaePageCapture={market:'amazon',shop:'Example shop',pageType:'product',sourceUrl:product.url,title:product.name,observedAt:'2026-01-01T00:00:00Z',products:[product],warnings:[]};
describe('retail JSON envelopes',()=>{
  it('retains the page envelope, all fields and coverage',async()=>{
    const spec=retailJsonSpec(page),data=JSON.parse(await (await buildJsonCollectionBlob(spec)).text());
    expect(data).toEqual(JSON.parse(formatJsonCollection(spec)));
    expect(data).toMatchObject({pageType:'product',title:page.title,products:[product],qualityCoverage:{total:1}});
  });
  it('retains queue counts, error identities and coverage for a recording',async()=>{
    const session:UaeSession={id:'s',market:'amazon',mode:'manual',active:false,paused:false,startedAt:page.observedAt,stoppedAt:page.observedAt,sourceTabId:1,sourceUrl:page.sourceUrl,products:page.products,
      tasks:[{key:'a',url:product.url,title:'A',state:'done',discoveredAt:page.observedAt},{key:'b',url:'https://example.test/product/2',title:'B',state:'failed',error:'DETAILS_MISSING',discoveredAt:page.observedAt}],nextRequestAt:0,consecutiveFailures:1,lastError:'DETAILS_MISSING'};
    const spec=retailJsonSpec(page,session),data=JSON.parse(await (await buildJsonCollectionBlob(spec)).text());
    expect(data).toEqual(JSON.parse(formatJsonCollection(spec)));
    expect(data).toMatchObject({schemaVersion:1,collection:{mode:'manual',completed:1,pending:0,failed:1,errors:[{url:'https://example.test/product/2',error:'DETAILS_MISSING'}]},qualityCoverage:{total:1}});
    expect(data).not.toHaveProperty('sourceTabId');
  });
  it('preserves selected and available product variants in JSON and Markdown exports',async()=>{
    const withOptions={...product,optionGroups:[{name:'Цвет',options:[{label:'Серый',selected:true},{label:'Чёрный',selected:false}]}]};
    const capture={...page,market:'dns' as const,products:[withOptions]};
    const json=JSON.parse(await (await buildJsonCollectionBlob(retailJsonSpec(capture))).text());
    const markdown=renderRetailExport(capture,'md',true);
    expect(json.products[0].optionGroups).toEqual(withOptions.optionGroups);
    expect(markdown).toContain('- Цвет: Серый (выбран)');
    expect(markdown).toContain('- Цвет: Чёрный');
  });
  it('retains structured shipping cost and durations in JSON and Markdown',async()=>{
    const shipping={...product,shippingDetails:{cost:1300,currency:'RUB',destinationCountry:'RU',handlingTime:{min:1,max:3,unit:'DAY'},transitTime:{min:1,max:11,unit:'DAY'}},deliveryCosts:[{type:'shipping',amount:1300,currency:'RUB'}]};
    const capture={...page,market:'citilink' as const,products:[shipping]};
    const json=JSON.parse(await (await buildJsonCollectionBlob(retailJsonSpec(capture))).text());
    const markdown=renderRetailExport(capture,'md',true);
    expect(json.products[0]).toMatchObject({shippingDetails:shipping.shippingDetails,deliveryCosts:shipping.deliveryCosts});
    expect(markdown).toContain('Стоимость доставки: 1300 RUB (shipping)');
    expect(markdown).toContain('Обработка: 1–3 DAY');
    expect(markdown).toContain('Перевозка: 1–11 DAY');
  });
  it('renders TXT as plain text with the same product fields',()=>{
    const text=renderRetailExport(page,'txt',true);
    expect(text).toContain('Example');
    expect(text).toContain('SKU: 9007199254740993');
    expect(text).not.toMatch(/^#{1,6}\s|^\s*[-*]\s/m);
  });
  it('exports dated, sourced indicative currency conversions without replacing source prices',()=>{
    const date=moscowDate(),captured={...page,observedAt:new Date().toISOString()},rates:ExchangeRates={rates:{AED:24.5},effectiveDate:date,requestDate:date,fetchedAt:Date.now(),source:'cbr'};
    const markdown=renderRetailExport(captured,'md',true,rates);
    expect(markdown).toContain('Банк России · '+date);
    expect(markdown).toContain('Ориентировочно в рублях: ≈ 2 450 ₽');
    const data=JSON.parse(renderRetailExport(captured,'json',true,rates));
    expect(data.currencyConversion).toMatchObject({basis:'indicative',target:'RUB',source:'cbr',effectiveDate:date,rates:{AED:24.5}});
    expect(data.products[0]).toMatchObject({price:100,currency:'AED',priceInRUBIndicative:2450});
    const minimum={...product,priceBasis:'range_minimum' as const};
    const minimumExport=JSON.parse(renderRetailExport({...captured,products:[minimum]},'json',true,rates));
    expect(minimumExport.products[0]).not.toHaveProperty('priceInRUBIndicative');
    const stale={...rates,requestDate:'2020-01-01'};
    const staleExport=JSON.parse(renderRetailExport(captured,'json',true,stale));
    expect(staleExport).not.toHaveProperty('currencyConversion');
    expect(staleExport.products[0]).not.toHaveProperty('priceInRUBIndicative');
    const oldCapture=JSON.parse(renderRetailExport(page,'json',true,rates));
    expect(oldCapture).not.toHaveProperty('currencyConversion');
    expect(oldCapture.products[0]).not.toHaveProperty('priceInRUBIndicative');
  });
});
