import type {MarketId} from './marketplaces';
import type {RecordingValue} from './recording-store';
import type {ExchangeRates} from './exchange-rates';
import {plainTextFromMarkdown} from './plain-text';

type PreparedRecording={data:string|Blob;name:string;countManifest?:import('./json-collection').JsonExportCountManifest};

async function asTextRecording(result:PreparedRecording):Promise<PreparedRecording>{
  if(!/\.md$/i.test(result.name))throw Error('EXPORT_FILENAME_FORMAT');
  const markdown=typeof result.data==='string'?result.data:await result.data.text();
  return {...result,data:new Blob([plainTextFromMarkdown(markdown)],{type:'text/plain;charset=utf-8'}),name:result.name.replace(/\.md$/i,'.txt')};
}

/** Only the selected, atomically read recording is exported. A replacement
 * with a different ID is never silently substituted. Provider serializers
 * are loaded on demand, and are shared with the contextual popup. */
export function requireRecording<T extends RecordingValue>(value:T|null,id:string):T{
  if(!value||value.id!==id)throw Error('RECORDING_STORAGE_EXPORT_CHANGED');
  return value;
}
export async function prepareFullRecording(market:MarketId,id:string,format:'json'|'md'|'txt'|'toon',ru:boolean,rates?:ExchangeRates|null){
  const providerFormat=format==='txt'?'md':format;
  if(market==='ozon'){
    const {preparePagedOzonRecording}=await import('./ozon-recording-export');
    const result=await preparePagedOzonRecording(id,providerFormat,ru);
    return format==='txt'?asTextRecording(result):result;
  }
  if(market==='ali'){
    const {preparePagedAliRecording}=await import('./ali-recording-export');
    const result=await preparePagedAliRecording(id,providerFormat,ru);
    return format==='txt'?asTextRecording(result):result;
  }
  if(market==='wb'){
    const {preparePagedWbRecording}=await import('./wb-recording-export');
    const result=await preparePagedWbRecording(id,providerFormat,ru);
    return format==='txt'?asTextRecording(result):result;
  }
  const {preparePagedRetailRecording}=await import('./retail-recording-export');
  return preparePagedRetailRecording(market,id,format,ru,rates);
}
