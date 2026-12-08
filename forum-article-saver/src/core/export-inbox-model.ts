export const INBOX_MAX_FILE=32*1024*1024,INBOX_MAX_BYTES=96*1024*1024,INBOX_MAX_ITEMS=12;
export interface ExportMeta{id:string;filename:string;at:number;size:number;mime:string;copyable:boolean}
export interface ExportFile extends ExportMeta{blob:Blob}
const allowed=/\.(?:txt|md|json|html|csv|zip)$/i;
export function exportName(raw:unknown):string|null{
  if(typeof raw!=='string')return null;
  const name=raw.replace(/[\x00-\x1f\x7f/\\]/g,'_').trim();
  return name.length>0&&name.length<=240&&allowed.test(name)?name:null;
}
export function exportMime(name:string):string{
  // Never render exported HTML in a privileged extension document if a
  // browser ignores download=; it must be handled as a file.
  return /\.zip$/i.test(name)?'application/zip':/\.json$/i.test(name)?'application/json':/\.csv$/i.test(name)?'text/csv;charset=utf-8':/\.html$/i.test(name)?'application/octet-stream':'text/plain;charset=utf-8';
}
export function inboxHasRoom(rows:readonly Pick<ExportMeta,'size'>[],bytes:number){
  return Number.isSafeInteger(bytes)&&bytes>0&&bytes<=INBOX_MAX_FILE&&rows.length<INBOX_MAX_ITEMS&&rows.reduce((n,r)=>n+r.size,0)+bytes<=INBOX_MAX_BYTES;
}
