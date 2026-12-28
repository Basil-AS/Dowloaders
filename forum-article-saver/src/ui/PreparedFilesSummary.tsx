import {useEffect,useMemo,useRef,useState} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {ChevronRight,Download,Folder} from 'lucide-preact';
import {listPrepared,subscribePreparedChanges} from '../core/export-inbox';
import type {ExportMeta} from '../core/export-inbox-model';
import type {Lang} from '../core/types';
import {AsyncState} from './AsyncState';
import {preparedFormat,preparedSize} from './prepared-view';

/** Small, live view of persisted exports for the workspace Files destination. */
export function PreparedFilesSummary({lang,downloadsHref}:{lang:Lang;downloadsHref?:string}){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  const [rows,setRows]=useState<ExportMeta[]>([]),[query,setQuery]=useState(''),[state,setState]=useState<'loading'|'ready'|'error'>('loading');
  const request=useRef(0);
  const refresh=(showLoading=false)=>{
    const id=++request.current;
    if(showLoading)setState('loading');
    void listPrepared().then(items=>{if(id===request.current){setRows(items);setState('ready');}},()=>{if(id===request.current)setState('error');});
  };
  useEffect(()=>{
    refresh(true);
    const unsubscribe=subscribePreparedChanges(()=>refresh());
    return()=>{request.current++;unsubscribe();};
  },[]);
  const filtered=useMemo(()=>{
    const normalized=query.trim().toLocaleLowerCase(lang);
    return normalized?rows.filter(row=>row.filename.toLocaleLowerCase(lang).includes(normalized)||preparedFormat(row).includes(normalized)):rows;
  },[rows,query,lang]);
  const formatLabel=(format:string)=>({md:'Markdown',txt:l('Текст','Text'),json:'JSON',toon:'TOON',html:'HTML',zip:'ZIP',xpi:'XPI',crx:'CRX',apk:'APK',apks:'APKS'}[format]??format.toUpperCase());
  const allUrl=browser.runtime.getURL('/files.html');
  return <section class="prepared-summary" aria-label={l('Готовые файлы','Prepared files')}>
    <div class="prepared-summary-toolbar">
      <label class="sr" for="prepared-summary-search">{l('Поиск файлов','Search files')}</label>
      <input id="prepared-summary-search" class="field" type="search" value={query} placeholder={l('Имя или формат файла','Filename or format')}
        onInput={event=>setQuery(event.currentTarget.value)}/>
      <a class="prepared-summary-search-action" href={allUrl} aria-label={l('Открыть все файлы','Open all files')}><ChevronRight size={16} strokeWidth={1.6} aria-hidden="true"/></a>
    </div>
    {state==='loading'&&<AsyncState kind="loading">{l('Загрузка файлов…','Loading files…')}</AsyncState>}
    {state==='error'&&<AsyncState kind="error" action={()=>refresh(true)} actionLabel={l('Повторить','Retry')}>{l('Хранилище файлов недоступно.','File storage is unavailable.')}</AsyncState>}
    {state==='ready'&&!filtered.length&&<AsyncState kind="empty">{query?l('Файлы не найдены','No matching files'):l('Нет готовых файлов','No prepared files')}</AsyncState>}
    {state==='ready'&&!!filtered.length&&<div class="prepared-summary-list" aria-label={l('Список готовых файлов','Prepared file list')}>
      {filtered.slice(0,3).map(row=><a class="prepared-summary-row" href={allUrl} key={row.id}>
        <Folder size={16} strokeWidth={1.6} aria-hidden="true"/>
        <span class="prepared-summary-name"><strong>{row.filename}</strong><small>{formatLabel(preparedFormat(row))} · {preparedSize(row.size,lang)}</small></span>
        <span class="prepared-summary-status">{l('Сохранён','Saved')}</span>
      </a>)}
    </div>}
    {state==='ready'&&filtered.length>3&&<p class="muted small">{l(`Показаны 3 из ${filtered.length} файлов`,`Showing 3 of ${filtered.length} files`)}</p>}
    <div class="prepared-summary-actions">
      <a class="prepared-summary-open" href={allUrl}><Folder size={16} strokeWidth={1.6} aria-hidden="true"/>{l('Открыть папку','Open folder')}</a>
      {downloadsHref&&<a class="prepared-summary-open" href={downloadsHref}><Download size={16} strokeWidth={1.6} aria-hidden="true"/>{l('Загрузить пакет по ссылке','Download package by URL')}</a>}
    </div>
  </section>;
}
