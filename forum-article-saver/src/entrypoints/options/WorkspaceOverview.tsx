import {Download} from 'lucide-preact';
import type {HistoryEntry} from '../../core/types';
import {FORMAT_LABEL} from '../../core/format';
import {AsyncState} from '../../ui/AsyncState';
import {WorkspaceIcons} from '../../ui/icons';
import {ActiveWorkPanel} from '../popup/ActiveWorkPanel';

type HistoryState={entries:HistoryEntry[];status:'loading'|'ready'|'error';retry:()=>void};

/** Read-only dashboard view over the same durable work and save history shown in their full sections. */
export function WorkspaceOverview({ru,history}:{ru:boolean;history:HistoryState}){
  const l=(r:string,e:string)=>ru?r:e;
  const recent=history.entries.slice(0,2);
  const IntegrationsIcon=WorkspaceIcons.integrations;
  const CollectionsIcon=WorkspaceIcons.collections;
  const MonitorIcon=WorkspaceIcons.monitor;
  return <div class="workspace-overview">
    <nav class="overview-quick-links" aria-label={l('Быстрые переходы','Quick links')}>
      <a class="overview-quick-link" href="#integrations"><IntegrationsIcon size={16} strokeWidth={1.6} aria-hidden="true"/><span>{l('Интеграции · 37','Integrations · 37')}</span></a>
      <a class="overview-quick-link" href="#collections"><CollectionsIcon size={16} strokeWidth={1.6} aria-hidden="true"/><span>{l('Коллекции','Collections')}</span></a>
      <a class="overview-quick-link" href="#monitor"><MonitorIcon size={16} strokeWidth={1.6} aria-hidden="true"/><span>{l('Мониторинг цен','Price watch')}</span></a>
      <a class="overview-quick-link" href="#downloads"><Download size={16} strokeWidth={1.6} aria-hidden="true"/><span>{l('Пакет по ссылке','Package by URL')}</span></a>
    </nav>
    <section class="overview-block" aria-labelledby="overview-active-title">
      <h3 id="overview-active-title">{l('Активные задачи','Active tasks')}</h3>
      <ActiveWorkPanel view="overview" ru={ru}/>
    </section>
    <section class="overview-block" aria-labelledby="overview-recent-title">
      <h3 id="overview-recent-title">{l('Последние операции','Recent operations')}</h3>
      {history.status==='loading'?<AsyncState kind="loading">{l('Загрузка истории…','Loading history…')}</AsyncState>:
        history.status==='error'?<AsyncState kind="error" action={history.retry} actionLabel={l('Повторить','Retry')}>{l('Не удалось загрузить историю.','Could not load history.')}</AsyncState>:
        recent.length===0?<AsyncState kind="empty">{l('Операций пока нет','No recent operations')}</AsyncState>:
        <ul class="overview-recent">{recent.map(entry=><li key={`${entry.url}|${entry.format}|${entry.ts}`}>
            <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 8a5.75 5.75 0 1 0 1.7-4.08L2.5 5.5M2.5 2.5v3h3m2.5-.25V8l2 1.25"/></svg>
            <div class="overview-recent-copy">
              {entry.url
                ? <a class="overview-recent-title" href={entry.url} target="_blank" rel="noreferrer">{entry.title||entry.site}</a>
                : <span class="overview-recent-title">{entry.title||entry.site}</span>}
              <span class="muted small">{entry.site} · {FORMAT_LABEL[entry.format]??entry.format}{entry.count>0?` · ${entry.count}`:''}</span>
            </div>
            <span class="overview-recent-status">{l('Завершено','Completed')}</span>
          </li>)}</ul>}
    </section>
  </div>;
}
