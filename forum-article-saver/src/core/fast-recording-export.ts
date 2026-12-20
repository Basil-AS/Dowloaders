import {fastKey,type FastSessionHeader,type FastRow} from './fast-listing';
import {openRecordingCollection} from './recording-repository';
import {exportFastCollection} from './fast-listing-export';
import {marketplaces,type MarketId} from './marketplaces';

/** Both surfaces prepare the exact selected recording, never a new capture. */
export async function prepareFastRecording(market:MarketId,id:string,format:'json'|'md'|'txt'|'toon',ru:boolean){
  const view=await openRecordingCollection<FastSessionHeader,FastRow>(fastKey(market),'rows',id);
  if(!view||view.meta.market!==market)throw Error('RECORDING_STORAGE_EXPORT_CHANGED');
  if(!view.count)throw Error('EMPTY_RECORDING');
  return exportFastCollection(view,format,ru,marketplaces[market].label);
}
