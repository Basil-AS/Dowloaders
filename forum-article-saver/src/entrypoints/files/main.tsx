import '../../ui/ui.css';
import { render } from 'preact';
import { useEffect,useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { listPrepared,readPrepared,deletePrepared } from '../../core/export-inbox';
import type { ExportMeta,ExportFile } from '../../core/export-inbox-model';
import { ConfirmProvider,useConfirmDialog } from '../../ui/ConfirmDialog';
import { copyTextToClipboard } from '../../core/clipboard';
import { androidRuntime } from '../../core/platform-runtime';
const ru=navigator.language.startsWith('ru'),l=(r:string,e:string)=>ru?r:e;
function FileRow({meta,remove}:{meta:ExportMeta;remove:()=>void}){
  const [file,setFile]=useState<ExportFile|null>(null),[href,setHref]=useState(''),[plain,setPlain]=useState<string|null>(null),[note,setNote]=useState('');
  useEffect(()=>{
    let live=true,url='';
    void readPrepared(meta.id).then(async v=>{
      if(!live||!v)return;
      url=URL.createObjectURL(v.blob);setHref(url);setFile(v);
      if(v.copyable){const text=await v.blob.text();if(live)setPlain(text);}
    }).catch(()=>{if(live)setNote(l('Не удалось открыть файл','File unavailable'));});
    return()=>{live=false;if(url)URL.revokeObjectURL(url);};
  },[meta.id]);
  let share:File|undefined;
  if(file)try{const candidate=new File([file.blob],meta.filename,{type:meta.mime});if(navigator.canShare?.({files:[candidate]}))share=candidate;}catch{}
  return <article class="prepared-item">
    <strong>{meta.filename}</strong>
    <p class="muted small">{new Date(meta.at).toLocaleString()} · {(meta.size/1024/1024).toFixed(2)} MB</p>
    <div class="actions">
      {href&&<a class="btn primary" href={href} download={meta.filename} onClick={()=>setNote(l('Запрос передан браузеру','Download requested'))}>{l('Скачать','Download')}</a>}
      {share&&<button class="btn" onClick={()=>void navigator.share({files:[share!]}).catch(()=>setNote(l('Не удалось поделиться','Share unavailable')))}>{l('Поделиться','Share')}</button>}
      {plain!==null&&<button class="btn" onClick={()=>void copyTextToClipboard(plain).then(()=>setNote(l('Скопировано','Copied')),()=>setNote(l('Не удалось скопировать','Copy unavailable')))}>{l('Копировать','Copy')}</button>}
      <button class="btn" onClick={remove}>{l('Удалить','Delete')}</button>
    </div>
    {note&&<p class="muted small" role="status">{note}</p>}
  </article>;
}
function App(){
  const ask=useConfirmDialog(),[rows,setRows]=useState<ExportMeta[]|null>(null),[error,setError]=useState('');
  const refresh=()=>void listPrepared().then(setRows,()=>setError(l('Хранилище недоступно','Storage unavailable')));
  useEffect(()=>{refresh();const onFocus=()=>refresh();window.addEventListener('focus',onFocus);return()=>window.removeEventListener('focus',onFocus);},[]);
  return <main class="opt prepared-files">
    <header class="opt-head"><h1>{l('Готовые файлы','Prepared files')}</h1><button class="btn" onClick={refresh}>{l('Обновить','Refresh')}</button></header>
    <p class="muted small">{l('Файлы хранятся локально до удаления. Скачивание или отправка выполняются по вашему нажатию.','Files stay local until deleted. Tap to download or share.')}</p>
    {error&&<p role="alert">{error}</p>}
    {rows===null&&!error?<p>{l('Загрузка…','Loading…')}</p>:rows?.length===0?<p>{l('Нет готовых файлов','No prepared files')}</p>:rows?.map(meta=><FileRow key={meta.id} meta={meta} remove={()=>ask(l('Удалить локальный файл?','Delete local file?'),()=>void deletePrepared(meta.id).then(refresh,()=>setError(l('Не удалось удалить','Delete failed'))))}/>)}
    <a class="btn" href={browser.runtime.getURL('/options.html')+'#monitor'}>{l('Мониторинг цен','Price watch')}</a>
  </main>;
}
void androidRuntime().then(m=>{if(m)document.documentElement.dataset.mobile='true';});
render(<ConfirmProvider><App/></ConfirmProvider>,document.getElementById('app')!);
