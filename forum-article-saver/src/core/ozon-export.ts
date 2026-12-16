import {formatOzonProductsFile,type OzonProduct,type OzonFormat,type OzonExportCollection} from './ozon';
import type {OzonSession} from './ozon-session';
import type {OzonRecordingMeta} from './ozon-store';
import {prepareMarketExport} from './market-export';

export const describeOzon=(p:OzonProduct)=>({title:p.title,id:p.sku,categories:p.breadcrumbs?.length?
  p.breadcrumbs.filter(c=>c.kind==='category').map(c=>c.name):p.categoryPath});
export function ozonRecordingCollection(s:OzonRecordingMeta,pendingSkus:string[]):OzonExportCollection{
  return {
    discovered:s.listingStats?.discovered??null,attempted:s.listingStats?.attempted??null,failed:s.listingStats?.failed??null,
    pending:pendingSkus.length,active:s.active,listingEnabled:!!s.listingEnabled,paused:!!s.paused,
    scope:'observed-listings-and-open-cards',recordingScope:s.recordingScope,sessionId:s.id,startedAt:s.startedAt,
    stoppedAt:s.stoppedAt,failedSkus:s.listingFailedSkus,pendingSkus,lastError:s.lastError};
}
export async function prepareOzonRecording(s:OzonSession,format:OzonFormat,ru:boolean){
  if(!s.products.length&&!s.sellers?.length)throw Error('EMPTY_RECORDING');
  const pendingSkus=[...new Set([...(s.listingQueue??[]).map(t=>t.sku),...(s.mobileCandidates??[]).map(t=>t.sku)])];
  return prepareMarketExport('Ozon',s,format,ru,describeOzon,rate=>formatOzonProductsFile(s.products,format,s.sellers,rate,ozonRecordingCollection(s,pendingSkus)));
}
