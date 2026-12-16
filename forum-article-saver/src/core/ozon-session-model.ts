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
  return recordingScope(s)==='listing'&&!!s.listingEnabled&&(s.listingSourceTabIds===undefined||s.listingSourceTabIds.includes(tabId));
}
export function admittedProduct(s:RecordingScopeState,sku:string):boolean{
  if(recordingScope(s)==='cards')return true;
  if(!s.listingEnabled)return false;
  return !!s.listingQueue?.some(t=>t.sessionId===s.id&&t.sku===sku)||!!s.mobileCandidates?.some(t=>t.sku===sku)||
    s.products.some(p=>p.sku===sku&&p.captureSource?.kind==='listing'&&(!p.captureSource.sessionId||p.captureSource.sessionId===s.id));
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

