import '../../ui/ui.css';
import { getManifestVersionName } from '../../core/build-metadata';
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { deletePrepared, listPrepared, readPrepared, subscribePreparedChanges } from '../../core/export-inbox';
import { INBOX_MAX_ITEMS, INBOX_MAX_BYTES, type ExportMeta } from '../../core/export-inbox-model';
import { ConfirmProvider, useConfirmDialog } from '../../ui/ConfirmDialog';
import { useSettings } from '../../ui/hooks';
import { AppHeader } from '../../ui/AppHeader';
import { AsyncState } from '../../ui/AsyncState';
import { preparedFormat, preparedSize, selectPreparedPage } from '../../ui/prepared-view';
import { copyTextToClipboard } from '../../core/clipboard';
import { androidRuntime } from '../../core/platform-runtime';
import type { Lang } from '../../core/types';

function FileRow({ meta, lang, disabled, remove }: { meta: ExportMeta; lang: Lang; disabled:boolean; remove: () => void }) {
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  const [href,setHref]=useState(''),[shareFile,setShareFile]=useState<File|null>(null),[plain,setPlain]=useState<string|null>(null);
  const [state,setState]=useState<'loading'|'ready'|'error'>('loading'),[revision,setRevision]=useState(0);
  const [notice,setNotice]=useState<'download'|'shareError'|'copied'|'copyError'|null>(null);
  const messages=ru?{download:'Запрос передан браузеру',shareError:'Не удалось поделиться',copied:'Скопировано',copyError:'Не удалось скопировать'}:
    {download:'Download requested',shareError:'Share unavailable',copied:'Copied',copyError:'Copy unavailable'};
  useEffect(()=>{
    let live=true,url='';
    setState('loading');setHref('');setPlain(null);setShareFile(null);setNotice(null);
    void readPrepared(meta.id).then(file=>{
      if(!live)return;
      if(!file||!(file.blob instanceof Blob)){setState('error');return;}
      url=URL.createObjectURL(file.blob);setHref(url);setState('ready');
      // Ready before the next explicit clipboard or share gesture.
      if(file.copyable)void file.blob.text().then(text=>{if(live)setPlain(text);},()=>{if(live)setNotice('copyError');});
      try{
        const candidate=new File([file.blob],file.filename,{type:file.mime});
        if(navigator.canShare?.({files:[candidate]}))setShareFile(candidate);
      }catch{/* Sharing depends on the platform. */}
    }).catch(()=>{if(live)setState('error');});
    return()=>{live=false;if(url)URL.revokeObjectURL(url);};
  },[meta.id,revision]);
  const date=new Date(meta.at),validDate=Number.isFinite(date.getTime());
  return <article class="prepared-item" aria-labelledby={'file-'+meta.id}>
    <h2 id={'file-'+meta.id}>{meta.filename}</h2>
    <p class="muted small"><time dateTime={validDate?date.toISOString():undefined}>{validDate?date.toLocaleString(lang):'—'}</time> · {preparedSize(meta.size,lang)}</p>
    {state==='loading'&&<AsyncState kind="loading">{l('Подготовка файла…','Preparing file…')}</AsyncState>}
    {state==='error'&&<AsyncState kind="error" action={()=>setRevision(n=>n+1)} actionLabel={l('Повторить','Retry')}>{l('Не удалось открыть файл','File unavailable')}</AsyncState>}
    <div class="actions">
      {href&&!disabled&&<a class="btn primary" href={href} download={meta.filename} onClick={()=>setNotice('download')}>{l('Скачать','Download')}</a>}
      {href&&disabled&&<button class="btn primary" disabled>{l('Скачать','Download')}</button>}
      {shareFile&&<button class="btn" disabled={disabled} onClick={()=>void navigator.share({files:[shareFile]}).catch(error=>{if(error?.name!=='AbortError')setNotice('shareError');})}>{l('Поделиться','Share')}</button>}
      {plain!==null&&<button class="btn" disabled={disabled} onClick={()=>void copyTextToClipboard(plain).then(()=>setNotice('copied'),()=>setNotice('copyError'))}>{l('Копировать','Copy')}</button>}
      <button class="link prepared-delete" disabled={disabled} onClick={remove}>{l('Удалить','Delete')}</button>
    </div>
    {notice&&<p role="status" class="muted small">{messages[notice]}</p>}
  </article>;
}

function App(){
  const {s,lang,patch}=useSettings(),ru=lang==='ru',l=(r:string,e:string)=>ru?r:e,title=l('Готовые файлы','Prepared files');
  const ask=useConfirmDialog();
  const [rows,setRows]=useState<ExportMeta[]>([]),[state,setState]=useState<'loading'|'ready'|'error'>('loading');
  const [deleteError,setDeleteError]=useState(false),[busy,setBusy]=useState(false);
  const [query,setQuery]=useState(''),[format,setFormat]=useState(''),[page,setPage]=useState(1);
  const request=useRef(0),mounted=useRef(false),deleting=useRef(false);
  const refresh=(showLoading=false)=>{
    const id=++request.current;
    if(showLoading)setState('loading');
    void listPrepared().then(items=>{if(mounted.current&&id===request.current){setRows(items);setState('ready');}},
      ()=>{if(mounted.current&&id===request.current)setState('error');});
  };
  useEffect(()=>{
    mounted.current=true;
    const wake=()=>refresh(),visible=()=>{if(!document.hidden)wake();};
    const stop=subscribePreparedChanges(wake);
    window.addEventListener('focus',wake);document.addEventListener('visibilitychange',visible);refresh(true);
    return()=>{mounted.current=false;request.current++;stop();window.removeEventListener('focus',wake);document.removeEventListener('visibilitychange',visible);};
  },[]);
  useEffect(()=>{document.title=title+' · Dowloaders';},[title]);
  const formats=useMemo(()=>[...new Set(rows.map(preparedFormat))].sort(),[rows]);
  const model=useMemo(()=>selectPreparedPage(rows,query,format,page),[rows,query,format,page]);
  useEffect(()=>{if(page!==model.page)setPage(model.page);},[page,model.page]);
  const remove=async(id:string)=>{
    if(deleting.current||state!=='ready')return;
    deleting.current=true;setBusy(true);setDeleteError(false);
    try{await deletePrepared(id);if(mounted.current){setRows(previous=>previous.filter(row=>row.id!==id));refresh(true);}}
    catch{if(mounted.current)setDeleteError(true);}
    finally{deleting.current=false;if(mounted.current)setBusy(false);}
  };
  if(!s)return null;
  const disabled=state!=='ready'||busy;
  return <main class="prepared-files">
    <AppHeader variant="utility" lang={lang} theme={s.theme} onTheme={theme=>patch({theme})} version={browser.runtime.getManifest().version} versionName={getManifestVersionName(browser.runtime.getManifest())} sectionLabel={title}
      links={[{label:l('Рабочая область','Workspace'),href:browser.runtime.getURL('/options.html')+'#overview'},{label:l('Загрузки','Downloads'),href:browser.runtime.getURL('/store.html')}]}/>
    <div class="prepared-heading"><h1>{title}</h1><button class="btn sm" disabled={busy||state==='loading'} onClick={()=>refresh(true)}>{l('Обновить','Refresh')}</button></div>
    <p class="muted small">{l('Файлы хранятся локально до удаления.','Files stay on this device until deleted.')}</p>
    {state==='loading'&&<AsyncState kind="loading">{l('Загрузка…','Loading…')}</AsyncState>}
    {state==='error'&&<AsyncState kind="error" action={()=>refresh(true)} actionLabel={l('Повторить','Retry')}>{rows.length?l('Хранилище недоступно. Показан предыдущий список.','Storage unavailable. Showing previous list.'):l('Хранилище недоступно','Storage unavailable')}</AsyncState>}
    {deleteError&&<p class="err small" role="alert">{l('Не удалось удалить','Delete failed')}</p>}
    {(rows.length>0||state==='ready')&&<div class="prepared-capacity">
      <span>{rows.length} / {INBOX_MAX_ITEMS} {l('файлов','files')}</span>
      <span>{preparedSize(model.bytes,lang)} / {preparedSize(INBOX_MAX_BYTES,lang)}</span>
      <progress aria-label={l('Использовано места','Storage used')} value={Math.min(model.bytes,INBOX_MAX_BYTES)} max={INBOX_MAX_BYTES}/>
    </div>}
    {rows.length>0&&<>
      <div class="prepared-filters">
        <input type="search" class="field" aria-label={l('Поиск файлов','Search files')} placeholder={l('Имя файла','Filename')} value={query} onInput={e=>{setQuery(e.currentTarget.value);setPage(1);}}/>
        <select class="field" aria-label={l('Формат файла','File format')} value={format} onChange={e=>{setFormat(e.currentTarget.value);setPage(1);}}>
          <option value="">{l('Все форматы','All formats')}</option>{formats.map(f=><option key={f} value={f}>{f.toUpperCase()}</option>)}
          {!!format&&!formats.includes(format)&&<option value={format}>{format.toUpperCase()}</option>}
        </select>
      </div>
      <div class="prepared-pagination"><span class="muted small" role="status">{model.total} / {rows.length}</span>
        {model.pages>1&&<div class="prepared-pager" aria-label={l('Страницы файлов','File pages')}>
          <button type="button" class="btn sm" disabled={model.page===1} onClick={()=>setPage(model.page-1)}>{l('Назад','Previous')}</button>
          <span class="small">{model.page} / {model.pages}</span>
          <button type="button" class="btn sm" disabled={model.page===model.pages} onClick={()=>setPage(model.page+1)}>{l('Далее','Next')}</button>
        </div>}
      </div>
      {!model.total&&<AsyncState kind="empty" action={()=>{setQuery('');setFormat('');setPage(1);}} actionLabel={l('Сбросить фильтры','Reset filters')}>{l('Ничего не найдено','No matches')}</AsyncState>}
      {!!model.rows.length&&<div class="prepared-list">{model.rows.map(meta=><FileRow key={meta.id} meta={meta} lang={lang} disabled={disabled}
        remove={()=>ask(l('Удалить файл «'+meta.filename+'» с этого устройства?','Delete “'+meta.filename+'” from this device?'),()=>void remove(meta.id))}/>)}</div>}
    </>}
    {state==='ready'&&!rows.length&&<AsyncState kind="empty">{l('Нет готовых файлов','No prepared files')}</AsyncState>}
    <footer><a class="link" href={browser.runtime.getURL('/options.html')+'#monitor'}>{l('Мониторинг цен','Price watch')}</a></footer>
  </main>;
}
void androidRuntime().then(mobile=>{if(mobile)document.documentElement.dataset.mobile='true';});
render(<ConfirmProvider><App /></ConfirmProvider>,document.getElementById('app')!);
