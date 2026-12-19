import type {ExportMeta} from '../core/export-inbox-model';
import type {Lang} from '../core/types';
export const PREPARED_PAGE_SIZE=4;
export const preparedFormat=(row:ExportMeta)=>row.filename.split('.').at(-1)?.toLowerCase()??'';
export function preparedSize(bytes:number,lang:Lang){
  const unit=bytes<1000?'byte':bytes<1000000?'kilobyte':'megabyte';
  const divisor=unit==='byte'?1:unit==='kilobyte'?1000:1000000;
  return new Intl.NumberFormat(lang,{style:'unit',unit,maximumFractionDigits:1}).format(bytes/divisor);
}
export function selectPreparedPage(rows:readonly ExportMeta[],query:string,format:string,requestedPage:number){
  const needle=query.trim().toLocaleLowerCase();
  const matches=rows.filter(row=>(!format||preparedFormat(row)===format)&&(!needle||row.filename.toLocaleLowerCase().includes(needle)));
  const total=matches.length,pages=Math.max(1,Math.ceil(total/PREPARED_PAGE_SIZE));
  const page=Math.min(pages,Math.max(1,Number.isFinite(requestedPage)?Math.floor(requestedPage):1));
  return {rows:matches.slice((page-1)*PREPARED_PAGE_SIZE,page*PREPARED_PAGE_SIZE),total,pages,page,bytes:rows.reduce((sum,row)=>sum+row.size,0)};
}
