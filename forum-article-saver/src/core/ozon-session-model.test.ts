import { describe, expect, it } from 'vitest';
import type { OzonProduct } from './ozon';
import { upsertOzonProduct } from './ozon-session-model';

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
