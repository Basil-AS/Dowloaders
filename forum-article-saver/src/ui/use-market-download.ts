import {useEffect,useRef,useState} from 'preact/hooks';
import type {MarketId} from '../core/marketplaces';
import {prepareFullRecording} from '../core/full-recording-export';
import {deliverExport,deliveryLabel} from '../core/export-delivery';
import {collectionExportErrorLabel,verifiedExportCountLabel} from './collection-export-status';
import type {ExchangeRates} from '../core/exchange-rates';
import type {JsonExportCountManifest} from '../core/json-collection';

type Prepared={data:string|Blob;name:string;countManifest?:JsonExportCountManifest};

/** One preparation/delivery at a time per popup. Pass only an explicit
 * recording ID to the durable exporter; never serialize a UI snapshot. */
export function useMarketDownload(market:MarketId,format:'md'|'txt'|'json'|'toon',ru:boolean,setStatus:(text:string)=>void){
  const [exporting,setExporting]=useState(false),locked=useRef(false),alive=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const run=async(prepare:()=>Promise<Prepared>)=>{
    if(locked.current)return;
    locked.current=true;setExporting(true);
    setStatus(ru?'Подготовка файла…':'Preparing file…');
    try{
      const prepared=await prepare();
      const result=await deliverExport(prepared.data,prepared.name,format);
      if(alive.current){
        const counts=prepared.countManifest?verifiedExportCountLabel(prepared.countManifest,ru):'';
        setStatus([deliveryLabel(result,ru),counts].filter(Boolean).join(' · '));
      }
    }catch(error){if(alive.current)setStatus(collectionExportErrorLabel(error,ru));}
    finally{locked.current=false;if(alive.current)setExporting(false);}
  };
  return {exporting,downloadPage:run,downloadRecording:(id:string,rates?:ExchangeRates|null)=>run(()=>rates===undefined?prepareFullRecording(market,id,format,ru):prepareFullRecording(market,id,format,ru,rates))};
}
