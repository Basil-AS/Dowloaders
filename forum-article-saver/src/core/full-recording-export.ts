import type {MarketId} from './marketplaces';
import type {AliSession} from './aliexpress-session';
import type {WbSession} from './wildberries-session';
import type {RecordingValue} from './recording-store';

/** Only the selected, atomically read recording is exported. A replacement
 * with a different ID is never silently substituted. Provider serializers
 * are loaded on demand, and are shared with the contextual popup. */
export function requireRecording<T extends RecordingValue>(value:T|null,id:string):T{
  if(!value||value.id!==id)throw Error('RECORDING_STORAGE_EXPORT_CHANGED');
  return value;
}
export async function prepareFullRecording(market:MarketId,id:string,format:'json'|'md',ru:boolean){
  if(market==='ozon'){
    const [{ozonRepository},{prepareOzonRecording}]=await Promise.all([import('./ozon-repository'),import('./ozon-export')]);
    return prepareOzonRecording(requireRecording(await ozonRepository.read(),id),format,ru);
  }
  const {readRecording}=await import('./recording-repository');
  if(market==='ali'){
    const {prepareAliExport}=await import('./ali-export');
    return prepareAliExport(requireRecording(await readRecording<AliSession>('aliSession'),id),format,ru);
  }
  if(market==='wb'){
    const {prepareWbExport}=await import('./wb-export');
    return prepareWbExport(requireRecording(await readRecording<WbSession>('wbSession'),id),format,ru);
  }
  const {preparePagedRetailRecording}=await import('./retail-recording-export');
  return preparePagedRetailRecording(market,id,format,ru);
}
