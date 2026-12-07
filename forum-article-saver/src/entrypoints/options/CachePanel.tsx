import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { useEffect,useState } from 'preact/hooks';
import { cacheRequest } from '../../core/page-cache-client';
import { PAGE_CACHE_LIMIT,summarizePages,type PageMeta,type CachedTopic } from '../../core/page-cache';
import type { Lang } from '../../core/types';
import { fmtWhen } from '../../ui/hooks';
export function CachePanel({lang,enabled,onChange}:{lang:Lang;enabled:boolean;onChange:(v:boolean)=>void}){
  const ask=useConfirmDialog();
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  const [topics,setTopics]=useState<CachedTopic[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const refresh=async()=>{
    setBusy(true);setError('');
    try{setTopics(summarizePages(await cacheRequest<PageMeta[]>({type:'fas/page-cache-list'})));}
    catch(e){setError(String((e as Error).message));}
    finally{setBusy(false);}
  };
  useEffect(()=>{void refresh();},[]);
  const clear=async(scope?:string)=>{
    setBusy(true);setError('');
    try{await cacheRequest<void>({type:'fas/page-cache-clear',scope});await refresh();}
    catch(e){setError(String((e as Error).message));setBusy(false);}
  };
  const bytes=topics.reduce((n,t)=>n+t.bytes,0),pages=topics.reduce((n,t)=>n+t.pages,0);
  const size=(n:number)=>n>=1048576?(n/1048576).toFixed(1)+' MiB':(n/1024).toFixed(1)+' KiB';
  return <section id="cache">
    <h2>{l('Кэш страниц · 4PDA','Page cache · 4PDA')}</h2>
    <div class="setting">
      <label class="label" for="forum-cache">{l('Хранить скачанные страницы','Keep downloaded pages')}</label>
      <p class="hint">{l('Сохраняются локально между запусками браузера. Последняя сохранённая страница перепроверяется; старые правки могут отсутствовать. Кэш общий для профиля браузера, не для аккаунта форума.','Stored locally across browser restarts. The latest cached page is refreshed; older edits may not be reflected. Cache belongs to the browser profile, not a forum account.')}</p>
      <div class="ctl"><span class="switch"><input id="forum-cache" type="checkbox" role="switch" checked={enabled} onChange={e=>onChange(e.currentTarget.checked)}/><i/></span></div>
    </div>
    <p class="num" aria-live="polite">{l('Тем','Topics')}: {topics.length} · {l('Страниц','Pages')}: {pages} · {size(bytes)} / {size(PAGE_CACHE_LIMIT)}</p>
    <div class="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,Math.round(bytes/PAGE_CACHE_LIMIT*100))}><i style={{width:Math.min(100,bytes/PAGE_CACHE_LIMIT*100)+'%'}}/></div>
    <div class="btn-row">
      <button class="btn sm" disabled={busy} onClick={()=>void refresh()}>{l('Обновить список','Refresh list')}</button>
      <button class="btn sm" disabled={busy||!topics.length} onClick={()=>ask(l('Удалить все сохранённые страницы?','Delete all cached pages?'),()=>void clear())}>{l('Очистить весь кэш','Clear all cache')}</button>
    </div>
    {topics.length>0&&<ul class="hist-list">{topics.map(topic=><li key={topic.scope}>
      <a href={topic.url} target="_blank" rel="noreferrer">{topic.title||topic.url}</a>
      <div class="faint small">{topic.pages} {l('стр.','pages')} · {size(topic.bytes)} · {fmtWhen(topic.updated,lang)}</div>
      <button class="link small" disabled={busy} onClick={()=>ask(l('Удалить кэш этой темы?','Delete cached pages for this topic?'),()=>void clear(topic.scope))}>{l('Удалить кэш темы','Clear topic cache')}</button>
    </li>)}</ul>}
    {!topics.length&&!busy&&<p class="muted small">{l('Кэш пуст','Cache is empty')}</p>}
    {error&&<p class="warn small">{error}</p>}
    <p class="faint small">{l('Отключение кэша не удаляет уже сохранённые страницы. При очистке во время экспорта кэш может заполниться снова. Лимит 256 МиБ; при заполнении экспорт продолжится без записи новых страниц.','Disabling cache does not delete saved pages. Active exports can repopulate the cache after clearing. Limit 256 MiB; exports continue without storing new pages when full.')}</p>
  </section>;
}
