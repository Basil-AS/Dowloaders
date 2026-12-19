import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { useEffect,useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { copyTextToClipboard } from '../../core/clipboard';
import { deliverExport,deliveryLabel } from '../../core/export-delivery';
import { diagnosticDetails,diagnosticLine,diagnosticReason,diagnosticSeverity,diagnosticStage,filterDiagnostics,severityLabel,type DiagnosticFilter,type Severity } from '../../core/diagnostic-view';
import type { readDiagnostics } from '../../core/diagnostics';
import {ADAPTERS} from '../../sites';
import {getSiteAdapterCapabilities} from '../../core/site-capabilities';
const siteCapabilities=getSiteAdapterCapabilities(ADAPTERS);
type Report=Awaited<ReturnType<typeof readDiagnostics>>;
const emptyFilter:DiagnosticFilter={site:'',severity:'',tab:'',task:''};
export function DiagnosticsPanel({ru,standalone=false}:{ru:boolean;standalone?:boolean}){
  const ask=useConfirmDialog();
  const [report,setReport]=useState<Report|null>(null),[open,setOpen]=useState(standalone),[live,setLive]=useState(true);
  const [note,setNote]=useState(''),[unavailable,setUnavailable]=useState(false),[filter,setFilter]=useState(emptyFilter),[limit,setLimit]=useState(40);
  const l=(r:string,e:string)=>ru?r:e;
  const read=async()=>await browser.runtime.sendMessage({type:'fas/debug-read'}) as Report|null;
  const refresh=async()=>{
    try{const data=await read();if(data)setReport(data);setUnavailable(!data);return data;}
    catch{setUnavailable(true);return null;}
  };
  useEffect(()=>{
    if(!open)return;
    let alive=true,timer:ReturnType<typeof setTimeout>;
    const poll=async()=>{
      try{const data=await read();if(alive){if(data)setReport(data);setUnavailable(!data);}}
      catch{if(alive)setUnavailable(true);}
      finally{if(alive&&live)timer=setTimeout(()=>void poll(),1500);}
    };
    void poll();return()=>{alive=false;clearTimeout(timer);};
  },[open,live]);
  const events=report?.events??[],shown=filterDiagnostics(events,filter).reverse();
  const update=(key:keyof DiagnosticFilter,value:string)=>{setFilter(v=>({...v,[key]:value}));setLimit(40);};
  const sites=[...new Set(events.map(e=>e.site))].sort(),tabs=[...new Set(events.flatMap(e=>e.tabId==null?[]:[e.tabId]))].sort((a,b)=>a-b);
  const tasks=[...new Map(events.filter(e=>e.taskId).map(e=>[e.taskId!,e.site])).entries()].reverse();
  const copy=async()=>{
    const r=await refresh();if(!r)return;
    const lines=filterDiagnostics(r.events,filter).map(e=>diagnosticLine(e,ru));
    try{await copyTextToClipboard('Forum & Article Saver '+r.version+'\n'+lines.join('\n'));setNote(l('Скопировано событий: ','Copied events: ')+lines.length);}
    catch{setNote(l('Не удалось скопировать; скачайте JSON','Copy failed; download JSON'));}
  };
  return <details class="debug-panel ozon-meta" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{l('Диагностика и логи','Diagnostics & logs')}</summary>
    {unavailable&&<p class="err small" role="status">{l('Нет связи с журналом. Показаны последние доступные данные.','Log unavailable. Showing last available data.')}</p>}
    {report&&<>
      <div class="debug-heading small"><b>v{report.version} · {shown.length}/{events.length} · {l('лимит','limit')} {report.limit??600}</b><label><input type="checkbox" checked={live} onChange={e=>setLive(e.currentTarget.checked)}/> {l('Автообновление','Live')}</label></div>
      <details class="debug-capabilities"><summary>{l('Адаптеры сайтов','Site adapters')} · {siteCapabilities.length}</summary>
        <ul class="small">{siteCapabilities.map(capability=><li key={capability.id}><b>{capability.name}</b> · {({article:l('статья','article'),post:l('пост','post'),topic:l('тема','topic'),repo:l('репозиторий','repository'),list:l('список','listing'),conversation:l('диалог','conversation')} as const)[capability.kind]} · {capability.paged?l('страницы','paged'):l('без страниц','single page')} · {capability.hasComments?l('комментарии','comments'):l('без комментариев','no comments')}{capability.fallback?' · '+l('резервный','fallback'):''}{capability.modeProvider==='dynamic'?' · '+l('режим зависит от страницы','page-dependent modes'):''}</li>)}</ul>
      </details>
      {!!report.writeFailures&&<p class="warn small">{l('Не удалось записать событий: ','Events not written: ')}{report.writeFailures}</p>}
      <div class="debug-filters">
        <select class="field" aria-label={l('Сайт','Site')} value={filter.site} onChange={e=>update('site',e.currentTarget.value)}>
          <option value="">{l('Все сайты','All sites')}</option>{sites.map(s=><option key={s}>{s}</option>)}
        </select>
        <select class="field" aria-label={l('Уровень','Severity')} value={filter.severity} onChange={e=>update('severity',e.currentTarget.value)}>
          <option value="">{l('Все уровни','All levels')}</option>{(['error','warning','success','info'] as Severity[]).map(s=><option key={s} value={s}>{severityLabel(s,ru)}</option>)}
        </select>
        <select class="field" aria-label={l('Вкладка','Tab')} value={filter.tab} onChange={e=>update('tab',e.currentTarget.value)}>
          <option value="">{l('Все вкладки','All tabs')}</option>{tabs.map(id=><option key={id} value={String(id)}>#{id}</option>)}
        </select>
        <select class="field" aria-label={l('Задача','Task')} value={filter.task} onChange={e=>update('task',e.currentTarget.value)}>
          <option value="">{l('Все задачи','All tasks')}</option>{tasks.map(([id,site])=><option key={id} value={id}>{site} · {id.slice(-12)}</option>)}
        </select>
      </div>
      <div class="debug-events">
        {shown.slice(0,limit).map((e,i)=><div class={'debug-event '+diagnosticSeverity(e)} key={e.at+':'+i}>
          <div class="small"><span class="muted">{new Date(e.at).toLocaleString(ru?'ru-RU':undefined,{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}.{String(e.at%1000).padStart(3,'0')}</span> · <b>{e.site}</b> · {diagnosticStage(e.stage,ru)}</div>
          <div class="small">{diagnosticReason(e,ru)} <span class="muted">({e.code})</span></div>
          {diagnosticDetails(e,ru)&&<div class="muted small">{diagnosticDetails(e,ru)}</div>}
        </div>)}
        {!shown.length&&<p class="muted small">{l('Нет событий по выбранным фильтрам','No matching events')}</p>}
      </div>
      {shown.length>limit&&<button class="link small" onClick={()=>setLimit(n=>n+40)}>{l('Показать ещё','Show more')} ({shown.length-limit})</button>}
    </>}
    <div class="actions">
      {!standalone&&<button class="btn" onClick={()=>void browser.tabs.create({url:browser.runtime.getURL('/options.html')+'#diagnostics'}).catch(()=>setNote(l('Не удалось открыть журнал','Could not open log')))}>{l('Открыть в отдельной вкладке','Open in a tab')}</button>}
      <button class="btn" onClick={()=>void refresh()}>{l('Обновить','Refresh')}</button>
      <button class="btn" onClick={()=>void copy()}>{l('Копировать','Copy')} TXT</button>
      <button class="btn" onClick={()=>void refresh().then(r=>{if(r)void deliverExport(JSON.stringify(r,null,2),'fas-debug-'+new Date().toISOString().slice(0,10)+'.json','json').then(result=>setNote(deliveryLabel(result,ru)),()=>setNote(l('Ошибка скачивания','Download failed')));})}>JSON</button>
    </div>
    <div class="actions">
      <button class="link small" onClick={()=>{setFilter(emptyFilter);setLimit(40);}}>{l('Сбросить фильтры','Reset filters')}</button>
      <button class="link small" onClick={()=>ask(l('Очистить локальный журнал? Записи товаров и кэш не затрагиваются.','Clear local log? Recordings and cache are unaffected.'),()=>void browser.runtime.sendMessage({type:'fas/debug-clear'}).then(ok=>{if(ok===true){setReport(null);void refresh();}else setNote(l('Не удалось очистить журнал','Could not clear log'));},()=>setNote(l('Не удалось очистить журнал','Could not clear log'))))}>{l('Очистить журнал','Clear log')}</button>
    </div>
    <p class="muted small">{l('Локально, до ','Local, up to ')}{report?.limit??600}{l(' событий. TXT — по фильтрам, JSON — весь журнал. Без URL, cookies, токенов, HTML и текста чатов.',' events. TXT uses filters; JSON includes the whole log. No URLs, cookies, tokens, HTML or chat content.')}</p>
    {note&&<p class="muted small" role="status">{note}</p>}
  </details>;
}
