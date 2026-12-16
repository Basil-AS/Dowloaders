import type { OzonSession } from './ozon-session';
import { mergeOzonProduct,ozonSnapshotFingerprint,type OzonProduct } from './ozon';

/** Structural sharing avoids a full browser.storage write on repeated identical observations. */
export function upsertOzonProduct(list: readonly OzonProduct[], product: OzonProduct): OzonProduct[] {
  list=normalizeOzonProducts(list as OzonProduct[]);
  const idx = list.findIndex(p => p.sku === product.sku);
  if (idx === -1) return [...list, product];
  const old = list[idx]!;
  const snapshot = mergeOzonProduct(old, product);
  const merged=old.captureSource?{...snapshot,captureSource:old.captureSource}:snapshot;
  if (ozonSnapshotFingerprint(old) === ozonSnapshotFingerprint(merged)) return list as OzonProduct[];
  const result = list.slice();
  result[idx] = merged;
  return result;
}

/** Collapse legacy duplicate SKUs without letting a later brief capture discard enrichment. */
export function normalizeOzonProducts(list: OzonProduct[]): OzonProduct[] {
  const map=new Map<string,OzonProduct>();
  for(const p of list){
    const old=map.get(p.sku);
    map.set(p.sku,old?{...mergeOzonProduct(old,p),captureSource:old.captureSource??p.captureSource}:p);
  }
  return map.size===list.length?list:[...map.values()];
}

/** Scope is independent of the listing scanner's on/off switch. */
export type RecordingScope='listing'|'cards';
export interface RecordingScopeState {
  id:string; recordingScope?:RecordingScope;listingEnabled?:boolean;
  listingSourceTabIds?:readonly number[];products:readonly OzonProduct[];
  listingQueue?:readonly {sku:string;sessionId:string}[];mobileCandidates?:readonly {sku:string}[];
}
export function recordingScope(s:RecordingScopeState):RecordingScope{
  return s.recordingScope??(s.listingEnabled||s.listingQueue?.length||s.mobileCandidates?.length||s.products.some(p=>p.captureSource?.kind==='listing')?'listing':'cards');
}
export function authorizedListingTab(s:RecordingScopeState,tabId:number):boolean{
  // A card recording may opt into individual listings. Only legacy listing
  // recordings without explicit attachments can observe all listing tabs.
  return !!s.listingEnabled && (s.listingSourceTabIds?.includes(tabId) ?? recordingScope(s)==='listing');
}
export function admittedProduct(s:RecordingScopeState,sku:string):boolean{
  if(recordingScope(s)==='cards')return true;
  if(!s.listingEnabled)return false;
  return !!s.listingQueue?.some(t=>t.sessionId===s.id&&t.sku===sku)||!!s.mobileCandidates?.some(t=>t.sku===sku)||
    s.products.some(p=>p.sku===sku&&p.captureSource?.kind==='listing'&&(!p.captureSource.sessionId||p.captureSource.sessionId===s.id));
}

/** Off suspends work without losing it. Clearing also turns discovery off
 * so the next DOM mutation cannot refill the queue behind the user's back. */
export function changeOzonListing(s: OzonSession, action: 'on'|'off'|'clear', sourceTab?: number): OzonSession {
  const enabled = action === 'on';
  const clear = action === 'clear';
  const scope = recordingScope(s);
  // Preserve the original card policy. A listing-only recording must never
  // start saving unrelated open cards, even when its queue becomes empty.
  const ids = s.listingSourceTabIds ?? (scope === 'cards' ? [] : undefined);
  const attached = enabled && ids && sourceTab !== undefined
    ? [...new Set([...ids, sourceTab])] : ids;
  return {
    ...s, recordingScope: scope, listingEnabled: enabled, listingSourceTabIds: attached,
    listingGeneration: (s.listingGeneration ?? 0) + 1,
    listingFailedSkus: enabled ? [] : s.listingFailedSkus,
    ...(clear ? { listingQueue: [], mobileCandidates: s.mobileCandidates ? [] : undefined, listingRetrySkus: [] } : {}),
    listingStats: {
      attempted: 0, added: 0, failed: 0, ...s.listingStats,
      phase: enabled && !s.paused ? 'scanning' : 'paused',
      queued: clear ? 0 : s.mobileCandidates?.length ?? s.listingQueue?.length ?? 0,
      ...(clear ? { admissionLimited: false } : {}),
    },
  };
}

/** Group by original discovery source, not by the currently attached tab. */
export function summarizeOzonSources(products:readonly OzonProduct[],queue:readonly {sku:string;listingUrl:string;renderDetails?:boolean}[],mobile:readonly {sku:string;listingUrl?:string}[]=[]){
  const groups=new Map<string,{url:string;saved:number;pending:number}>();
  const group=(url:string)=>{const entry=groups.get(url)??{url,saved:0,pending:0};groups.set(url,entry);return entry;};
  for(const p of products)if(p.captureSource?.listingUrl)group(p.captureSource.listingUrl).saved++;
  const pending=new Set<string>();
  for(const item of [...queue,...mobile]){
    if(!item.listingUrl||pending.has(item.sku))continue;
    pending.add(item.sku);group(item.listingUrl).pending++;
  }
  return [...groups.values()];
}
