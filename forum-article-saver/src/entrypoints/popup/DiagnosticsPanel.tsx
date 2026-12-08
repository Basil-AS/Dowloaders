import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { copyTextToClipboard } from '../../core/clipboard';
import { deliverExport,deliveryLabel } from '../../core/export-delivery';
import type { readDiagnostics } from '../../core/diagnostics';
type Report=Awaited<ReturnType<typeof readDiagnostics>>;
export function DiagnosticsPanel({ru}:{ru:boolean}){
  const ask=useConfirmDialog();
  const [report,setReport]=useState<Report|null>(null);
  const [note,setNote]=useState('');
  const l=(r:string,e:string)=>ru?r:e;
  const refresh=async()=>{
    try{
      const data=await browser.runtime.sendMessage({type:'fas/debug-read'}) as Report|null;
      setReport(data);setNote(data?'':l('Журнал недоступен','Log unavailable'));return data;
    }catch{setNote(l('Журнал недоступен','Log unavailable'));return null;}
  };
  return <details class="debug-panel ozon-meta" onToggle={e=>{if(e.currentTarget.open)void refresh();}}>
    <summary>{l('Диагностика и логи','Diagnostics & logs')}</summary>
    <p class="muted small">{l('Локально, последние 200 событий. Без cookies, токенов, URL поиска, текста чатов и HTML.','Local, last 200 events. No cookies, tokens, search URLs, chat text or HTML.')}</p>
    {report&&<><p class="muted small">v{report.version} · {report.events.length} {l('событий','events')}</p>
      <div class="debug-events">{report.events.slice(-8).reverse().map((e,i)=><div class="small" key={i}>
        <span class="muted">{new Date(e.at).toLocaleTimeString()}</span> · {e.site} · {e.stage} · <strong>{e.code}</strong>{e.item?' #'+e.item:''}
        {e.tabId!=null?' · '+l('вкладка ','tab ')+e.tabId:''}{e.page!=null?' · '+l('стр. ','page ')+e.page:''}{e.total!=null?' · '+(e.done??0)+'/'+e.total:''}{e.failed?' · '+l('ошибки ','errors ')+e.failed:''}{e.detail?.status!=null?' · HTTP '+e.detail.status:''}{e.detail?.skeleton?' · skeleton':''}{e.catalog?' · '+e.catalog:''}{e.adapter?' · '+e.adapter:''}{e.platform?' · '+e.platform:''}{e.layout?' · '+e.layout:''}{e.discovered!=null?' · '+(e.stage==='discover'?'+':'')+e.discovered:''}
      </div>)}</div></>}
    <div class="actions">
      <button class="btn" onClick={()=>void refresh()}>{l('Обновить','Refresh')}</button>
      <button class="btn" onClick={()=>void refresh().then(async r=>{if(r){try{await copyTextToClipboard(JSON.stringify(r,null,2));setNote(l('Скопировано','Copied'));}catch{setNote(l('Не удалось скопировать; скачайте JSON','Copy failed; download JSON'));}}})}>{l('Копировать','Copy')}</button>
      <button class="btn" onClick={()=>void refresh().then(r=>{if(r)void deliverExport(JSON.stringify(r,null,2),'fas-debug-'+new Date().toISOString().slice(0,10)+'.json','json').then(result=>setNote(deliveryLabel(result,ru)),e=>setNote(String(e)));})}>JSON</button>
    </div>
    <button class="link small" onClick={()=>ask(l('Очистить локальный журнал?','Clear local log?'),()=>void browser.runtime.sendMessage({type:'fas/debug-clear'}).then(()=>refresh()))}>{l('Очистить журнал','Clear log')}</button>
    {note&&<p class="muted small" role="status">{note}</p>}
  </details>;
}
