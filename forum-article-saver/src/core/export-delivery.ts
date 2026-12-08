import { browser } from 'wxt/browser';
import { MIME } from './format';
import type { Format } from './types';
import { androidRuntime } from './platform-runtime';
import { saveBlob } from './run';
import { showMobileDownload } from './mobile-download';
import { INBOX_MAX_FILE,type ExportMeta } from './export-inbox-model';
export interface Delivery{manualDownload:boolean;inboxId?:string}
export function openPreparedFiles(){
  return browser.tabs.create({url:browser.runtime.getURL('/files.html'),active:true});
}
export async function deliverExport(value:string|Blob,name:string,format:Format,mobile?:boolean):Promise<Delivery>{
  if(!(mobile??await androidRuntime()))return {manualDownload:saveBlob(value,name,format)};
  const blob=typeof value==='string'?new Blob([value],{type:MIME[format]}):value;
  try{
    if(!browser.extension?.inIncognitoContext&&blob.size>0&&blob.size<=INBOX_MAX_FILE){
      // Firefox supports structured clone; keep binary ZIP bytes intact.
      const r=await browser.runtime.sendMessage({type:'fas/prepare-file',filename:name,data:await blob.arrayBuffer()}) as {meta?:ExportMeta;error?:string}|undefined;
      if(r?.meta?.id)return {manualDownload:true,inboxId:r.meta.id};
    }
  }catch{/* Preserve the previous user-tappable fallback, including private mode. */}
  showMobileDownload(blob,name,document,typeof value==='string'?value:undefined);
  return {manualDownload:true};
}
export function deliveryLabel(result:Delivery,ru:boolean){
  return result.inboxId?(ru?'Файл готов · в разделе «Готовые файлы»':'File ready in Prepared files'):
    result.manualDownload?(ru?'Файл готов. Нажмите «Скачать».':'File ready. Tap Download.'):
    (ru?'Экспорт запущен':'Export started');
}
