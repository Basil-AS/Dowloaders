import {useMemo,useState} from 'preact/hooks';
import type {HistoryEntry,Lang} from '../core/types';
import {FORMAT_LABEL} from '../core/format';
import {fmtWhen} from './format-time';
import {AsyncState} from './AsyncState';

export function filterHistory(entries:HistoryEntry[],query:string,site:string){
  const needle=query.trim().toLocaleLowerCase();
  return entries.filter(entry=>(!site||entry.site===site)&&(!needle||[entry.title,entry.url,entry.site,entry.filename,entry.format].some(value=>String(value??'').toLocaleLowerCase().includes(needle))));
}
const safeLink=(value:string)=>{try{const u=new URL(value);return (u.protocol==='https:'||u.protocol==='http:')&&!u.username&&!u.password?u.href:undefined;}catch{return undefined;}};
export function HistoryList({entries,lang,onExport,onClear}:{entries:HistoryEntry[];lang:Lang;onExport:()=>void;onClear:()=>void}){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  const [query,setQuery]=useState(''),[site,setSite]=useState('');
  const sites=useMemo(()=>[...new Set(entries.map(entry=>entry.site))].sort((a,b)=>a.localeCompare(b,lang)),[entries,lang]);
  const activeSite=sites.includes(site)?site:'';
  const visible=useMemo(()=>filterHistory(entries,query,activeSite),[entries,query,activeSite]);
  return <>
    <div class="history-toolbar">
      <input class="field" type="search" aria-label={l('Поиск в истории','Search history')} placeholder={l('Название или сайт','Title or site')} value={query} onInput={e=>setQuery(e.currentTarget.value)}/>
      <select class="field" aria-label={l('Фильтр по сайту','Filter by site')} value={activeSite} onChange={e=>setSite(e.currentTarget.value)}>
        <option value="">{l('Все сайты','All sites')}</option>{sites.map(value=><option key={value} value={value}>{value}</option>)}
      </select>
      <button class="btn sm" disabled={!entries.length} onClick={onExport}>{l('Экспорт JSON','Export JSON')}</button>
      <button class="link small" disabled={!entries.length} onClick={onClear}>{l('Очистить','Clear')}</button>
    </div>
    <p class="history-count muted small" role="status">{visible.length} / {entries.length}</p>
    {!visible.length?<AsyncState kind="empty">{entries.length?l('Ничего не найдено','No matches'):l('История пуста','No history')}</AsyncState>:
      <ul class="workspace-history">{visible.map(entry=>{
        const href=safeLink(entry.url),date=new Date(entry.ts);
        return <li key={entry.url+'|'+entry.format+'|'+entry.ts}>
          <div class="history-main">{href?<a href={href} target="_blank" rel="noreferrer">{entry.title||entry.url}</a>:<span>{entry.title||entry.url}</span>}
            <span class="muted small">{entry.site} · {FORMAT_LABEL[entry.format]??entry.format}{entry.count>0?' · '+entry.count:''}</span>
          </div><time dateTime={Number.isFinite(date.getTime())?date.toISOString():undefined} class="muted small">{fmtWhen(entry.ts,lang)}</time>
        </li>;
      })}</ul>}
  </>;
}
