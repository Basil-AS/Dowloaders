import { describe, expect, it } from 'vitest';
import type { OzonProduct } from './ozon';
import {changeOzonListing,upsertOzonProduct,authorizedListingTab,admittedProduct,summarizeOzonSources} from './ozon-session-model';

const product = (sku: string, capturedAt = '2026-01-01', description: string | null = null): OzonProduct => ({
  sku, title: 'Product ' + sku, url: 'https://ozon.ru/product/item-' + sku + '/',
  capturedAt, currency: 'RUB', cardPrice: 100, cardPriceLabel: 'Card', price: 120,
  originalPrice: null, available: true, rating: 5, reviewCount: 2, brand: null,
  description, composition: null, characteristics: [], seller: null,
});
describe('Ozon session structural sharing', () => {
  it('deduplicates unchanged snapshots despite different capturedAt', () => {
    const list = [product('101')];
    const after = upsertOzonProduct(list, product('101', '2026-02-02'));
    expect(after).toBe(list);
    expect(after[0]!.capturedAt).toBe('2026-01-01');
  });
  it('enriches an existing product without affecting other products', () => {
    const a = product('101'); const b = product('102');
    const before = [a, b];
    const after = upsertOzonProduct(before, product('101', '2026-02-02', 'More details'));
    expect(after).not.toBe(before);
    expect(after).toHaveLength(2);
    expect(after[0]!.description).toBe('More details');
    expect(after[1]!).toBe(b);
    expect(before[0]!.description).toBeNull();
  });
  it('keeps distinct SKU records under high duplicate traffic', () => {
    let records: OzonProduct[] = [];
    for (let i = 0; i < 100; i++) records = upsertOzonProduct(records, product(String(10000+i)));
    const same = records;
    for (let i = 0; i < 2000; i++) records = upsertOzonProduct(records, product(String(10000 + (i % 100)), '2026-02-02'));
    expect(records).toBe(same);
    expect(records).toHaveLength(100);
  });
});

it('retains structural sharing when only evidence and variant timestamps change',()=>{
  const observation=(at:string):OzonProduct=>({...product('101',at),fieldEvidence:{price:{source:'state:webPrice',observedAt:at}},
    variants:[{aspect:'Size',value:'Example',sku:'102',price:120,available:true,selected:false,observedAt:at,priceBasis:'unknown'}]});
  const first=[observation('2025-01-01')];
  expect(upsertOzonProduct(first,observation('2025-01-02'))).toBe(first);
  const updated=observation('2025-01-03');updated.price=121;
  expect(upsertOzonProduct(first,updated)[0]?.price).toBe(121);
});

it('isolates attached listing tabs and keeps the recording scope when scanning is disabled',()=>{
  const s={id:'fixture',recordingScope:'listing' as const,listingEnabled:true,listingSourceTabIds:[7],products:[],listingQueue:[{sku:'101',sessionId:'fixture'},{sku:'102',sessionId:'other'}]};
  expect(authorizedListingTab(s,7)).toBe(true);
  expect(authorizedListingTab(s,8)).toBe(false);
  expect(admittedProduct(s,'101')).toBe(true);
  expect(admittedProduct(s,'102')).toBe(false);
  expect(admittedProduct(s,'103')).toBe(false);
  expect(admittedProduct({...s,listingEnabled:false},'101')).toBe(false);
  expect(admittedProduct({...s,recordingScope:'cards',listingEnabled:false},'103')).toBe(true);
});

it('reports pending jobs by original source instead of their current transport tab',()=>{
  const a='https://www.ozon.ru/search/?text=sample',b='https://www.ozon.ru/category/sample-1234/';
  const saved={...product('101'),captureSource:{kind:'listing' as const,listingType:'search' as const,listingUrl:a,position:1,observedAt:'2026-01-01'}};
  expect(summarizeOzonSources([saved],[{sku:'102',listingUrl:a},{sku:'103',listingUrl:b}],[{sku:'102',listingUrl:a}])).toEqual([{url:a,saved:1,pending:1},{url:b,saved:0,pending:1}]);
});

describe('live listing controls', () => {
  const s = {
    id:'test', active:true, startedAt:'2026-01-01', stoppedAt:null, lastError:null,
    recordingScope:'cards' as const, products:[product('101')], sellers:[],
    listingGeneration:7, listingRetrySkus:['102'], listingSourceTabIds:[],
    listingStats:{queued:1,attempted:4,added:1,failed:1,admissionLimited:true},
  };
  it('only attaches opted-in tabs and preserves the card policy when toggled', () => {
    const on = changeOzonListing(s,'on',9);
    expect(authorizedListingTab(on,9)).toBe(true);
    expect(authorizedListingTab(on,10)).toBe(false);
    expect(admittedProduct(on,'103')).toBe(true);
    const off = changeOzonListing(on,'off');
    expect(authorizedListingTab(off,9)).toBe(false);
    expect(off.listingRetrySkus).toEqual(['102']);
    expect(changeOzonListing(off,'on',9).listingSourceTabIds).toEqual([9]);
  });
  it('invalidates pending work while preserving results, pause and listing isolation', () => {
    const on = changeOzonListing({...s, recordingScope:'listing', paused:true},'on',9);
    const clear = changeOzonListing(on,'clear');
    expect(clear).toMatchObject({listingQueue:[],listingRetrySkus:[],listingEnabled:false,paused:true,
      listingGeneration:9,listingStats:{queued:0,attempted:4,admissionLimited:false}});
    expect(clear.products).toBe(s.products);
    expect(clear.sellers).toBe(s.sellers);
    expect(admittedProduct(clear,'103')).toBe(false);
  });
});
