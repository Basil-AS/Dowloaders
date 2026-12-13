import { mergeOzonProduct,ozonSnapshotFingerprint,type OzonProduct } from './ozon';

/** Structural sharing avoids a full browser.storage write on repeated identical observations. */
export function upsertOzonProduct(list: readonly OzonProduct[], product: OzonProduct): OzonProduct[] {
  const idx = list.findIndex(p => p.sku === product.sku);
  if (idx === -1) return [...list, product];
  const old = list[idx]!;
  const merged = mergeOzonProduct(old, product);
  if (ozonSnapshotFingerprint(old) === ozonSnapshotFingerprint(merged)) return list as OzonProduct[];
  const result = list.slice();
  result[idx] = merged;
  return result;
}
