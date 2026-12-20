import type {Lang} from '../core/types';

export type RetailExportFormat='md'|'txt'|'json'|'toon';
export function RetailFormatControl({market,lang,value,onChange}:{market:string;lang:Lang;value:RetailExportFormat;onChange:(value:RetailExportFormat)=>void}){
  return <div class="ozon-format-row market-format-row"><span>{lang==='ru'?'Формат':'Format'}</span><div class="seg" role="radiogroup" aria-label={lang==='ru'?'Формат экспорта':'Export format'}>
    {(['md','txt','json','toon'] as const).map(format=><label key={format}><input type="radio" name={market+'-format'} value={format} checked={value===format} onChange={()=>onChange(format)}/>{format.toUpperCase()}</label>)}
  </div></div>;
}
