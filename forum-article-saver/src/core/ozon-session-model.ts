import { mergeOzonProduct, type OzonProduct } from './ozon';

/** Structural sharing avoids a full browser.storage write on repeated identical observations. */
export function upsertOzonProduct(list: readonly OzonProduct[], product: OzonProduct): OzonProduct[] {
  const idx = list.findIndex(p => p.sku === product.sku);
  if (idx === -1) return [...list, product];
  const old = list[idx]!;
  const merged = mergeOzonProduct(old, product);
  // capturedAt changes each time the parser runs; it is not a data change.
  const { capturedAt: oldAt, ...oldFields } = old;
  const { capturedAt: nextAt, ...newFields } = merged;
  if (JSON.stringify(oldFields) === JSON.stringify(newFields)) return list as OzonProduct[];
  const result = list.slice();
  result[idx] = merged;
  return result;
}
