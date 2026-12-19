import type {MarketId} from './marketplaces';
import type {RecordingValue} from './recording-store';
import type {ExchangeRates} from './exchange-rates';

/** Only the selected, atomically read recording is exported. A replacement
 * with a different ID is never silently substituted. Provider serializers
 * are loaded on demand, and are shared with the contextual popup. */
export function requireRecording<T extends RecordingValue>(value:T|null,id:string):T{
  if(!value||value.id!==id)throw Error('RECORDING_STORAGE_EXPORT_CHANGED');
  return value;
}
export async function prepareFullRecording(market:MarketId,id:string,format:'json'|'md'|'txt',ru:boolean,rates?:ExchangeRates|null){
  const providerFormat=format==='txt'?'md':format;
  if(market==='ozon'){
    const {preparePagedOzonRecording}=await import('./ozon-recording-export');
    return preparePagedOzonRecording(id,providerFormat,ru);
  }
  if(market==='ali'){
    const {preparePagedAliRecording}=await import('./ali-recording-export');
    return preparePagedAliRecording(id,providerFormat,ru);
  }
  if(market==='wb'){
    const {preparePagedWbRecording}=await import('./wb-recording-export');
    return preparePagedWbRecording(id,providerFormat,ru);
  }
  const {preparePagedRetailRecording}=await import('./retail-recording-export');
  return preparePagedRetailRecording(market,id,format,ru,rates);
}
