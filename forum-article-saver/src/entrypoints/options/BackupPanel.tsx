import {useEffect,useRef,useState} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {indexedDbBackupFilename,prepareIndexedDbBackup} from '../../core/indexeddb-backup';
import {
  describeRestoreError,
  executeIndexedDbRestore,
  inspectIndexedDbBackup,
  type BackupPreview,
} from '../../core/indexeddb-restore-workflow';
import type {Msg,WorkOverview} from '../../core/messages';
import {useConfirmDialog} from '../../ui/ConfirmDialog';
import {IconDownload,IconUpload} from '../../ui/icons';

type StagedImport={name:string;bytes:Uint8Array;preview:BackupPreview};

function formatBytes(bytes:number,ru:boolean):string{
  if(bytes<1024)return `${bytes} ${ru?'Б':'B'}`;
  if(bytes<1024*1024)return `${(bytes/1024).toFixed(1)} ${ru?'КБ':'KB'}`;
  return `${(bytes/(1024*1024)).toFixed(2)} ${ru?'МБ':'MB'}`;
}

export function BackupPanel({ru}:{ru:boolean}){
  const l=(r:string,e:string)=>ru?r:e;
  const ask=useConfirmDialog();
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState('');
  const [file,setFile]=useState<{url:string;name:string}|null>(null);
  const [restoreBusy,setRestoreBusy]=useState(false);
  const [restoreNote,setRestoreNote]=useState('');
  const [restoreError,setRestoreError]=useState(false);
  const [staged,setStaged]=useState<StagedImport|null>(null);
  const lock=useRef(false),urlRef=useRef(''),alive=useRef(false),inputRef=useRef<HTMLInputElement>(null);

  useEffect(()=>{
    alive.current=true;
    return()=>{
      alive.current=false;
      if(urlRef.current)URL.revokeObjectURL(urlRef.current);
    };
  },[]);

  const create=async()=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setFile(null);setNote(l('Подготовка и проверка копии…','Preparing and verifying backup…'));
    try{
      const prepared=await prepareIndexedDbBackup();
      const url=URL.createObjectURL(new Blob([prepared.bytes.slice().buffer as ArrayBuffer],{type:'application/json'}));
      const name=indexedDbBackupFilename(prepared.createdAt);
      if(!alive.current){URL.revokeObjectURL(url);return;}
      if(urlRef.current)URL.revokeObjectURL(urlRef.current);
      urlRef.current=url;setFile({url,name});
      setNote(l(
        `Проверена копия: ${prepared.databaseCount} баз, ${prepared.recordCount} записей. Нажмите «Сохранить копию».`,
        `Verified backup: ${prepared.databaseCount} databases, ${prepared.recordCount} records. Click Save backup.`,
      ));
    }catch{
      if(alive.current)setNote(l('Не удалось создать или проверить резервную копию. Данные не изменены.','Could not create or verify the backup. No data was changed.'));
    }finally{lock.current=false;if(alive.current)setBusy(false);}
  };

  const pickFile=async(event:Event)=>{
    const input=event.currentTarget as HTMLInputElement;
    const picked=input.files?.[0];
    input.value='';
    if(!picked||lock.current)return;
    lock.current=true;setRestoreBusy(true);setRestoreError(false);setStaged(null);
    setRestoreNote(l('Проверка контрольной суммы SHA-256 и схемы…','Verifying SHA-256 checksum and schema…'));
    try{
      const bytes=new Uint8Array(await picked.arrayBuffer());
      const preview=await inspectIndexedDbBackup(bytes);
      if(!alive.current)return;
      setStaged({name:picked.name,bytes,preview});
      setRestoreNote(l(
        `Архив проверен: ${preview.databaseCount} баз, ${preview.recordCount} записей (${formatBytes(preview.bytesLength,true)}).`,
        `Archive verified: ${preview.databaseCount} databases, ${preview.recordCount} records (${formatBytes(preview.bytesLength,false)}).`,
      ));
    }catch(error){
      if(alive.current){
        setRestoreError(true);
        setRestoreNote(describeRestoreError(error,ru));
      }
    }finally{lock.current=false;if(alive.current)setRestoreBusy(false);}
  };

  const runRestore=async()=>{
    if(!staged||lock.current)return;
    lock.current=true;setRestoreBusy(true);setRestoreError(false);
    setRestoreNote(l('Проверка активных задач и восстановление баз…','Checking active tasks and restoring databases…'));
    try{
      const result=await executeIndexedDbRestore(staged.bytes,{
        storage:{
          get:(keys)=>browser.storage.local.get(keys??null) as Promise<Record<string,unknown>>,
        },
        readActiveWork:()=>browser.runtime.sendMessage({type:'fas/work'} satisfies Msg) as Promise<WorkOverview|undefined>,
      });
      if(!alive.current)return;
      setStaged(null);
      setRestoreNote(l(
        `Восстановлено баз: ${result.restoredDatabases.length}, пропущено идентичных: ${result.skippedDatabases.length} (${result.recordCount} записей).`,
        `Restored databases: ${result.restoredDatabases.length}, skipped identical: ${result.skippedDatabases.length} (${result.recordCount} records).`,
      ));
    }catch(error){
      if(alive.current){
        setRestoreError(true);
        setRestoreNote(describeRestoreError(error,ru));
      }
    }finally{lock.current=false;if(alive.current)setRestoreBusy(false);}
  };

  const confirmRestore=()=>{
    if(!staged)return;
    ask(
      l(
        `Восстановить ${staged.preview.databaseCount} баз (${staged.preview.recordCount} записей) из «${staged.name}»? Существующие непустые базы не перезаписываются.`,
        `Restore ${staged.preview.databaseCount} databases (${staged.preview.recordCount} records) from “${staged.name}”? Existing non-empty databases will not be overwritten.`,
      ),
      ()=>void runRestore(),
      l('Восстановить','Restore'),
      false,
    );
  };

  const anyBusy=busy||restoreBusy;
  return <section class="backup-panel" aria-labelledby="backup-title">
    <h3 id="backup-title">{l('Кэш и данные','Cache and data')}</h3>
    <div class="setting stack">
      <span class="label">{l('Резервная копия','Backup')}</span>
      <p class="hint">{l('Экспорт существующих локальных баз IndexedDB. Копирование проверяет размеры и SHA-256 и ничего не изменяет. Базы читаются отдельно; активный сбор может продолжиться во время подготовки.','Export existing local IndexedDB databases. The snapshot verifies sizes and SHA-256 without changing data. Databases are read separately; an active capture may continue while it is prepared.')}</p>
      <div class="btn-row">
        <button type="button" class="btn" disabled={anyBusy} onClick={()=>void create()}><IconDownload/>{busy?l('Подготовка…','Preparing…'):l('Создать резервную копию','Create backup')}</button>
        {file&&<a class="btn primary" href={file.url} download={file.name}>{l('Сохранить копию','Save backup')}</a>}
      </div>
      {note&&<p role="status" class="muted small">{note}</p>}
    </div>
    <div class="setting stack">
      <span class="label">{l('Восстановление из копии','Restore from backup')}</span>
      <p class="hint">{l('Импорт проверенного JSON-архива в пустые локальные базы. Перед записью проверяются SHA-256, схема, отсутствие активного сбора и конфликтов со старым форматом.','Import a verified JSON archive into empty local databases. Verifies SHA-256, schema, idle writers and legacy storage conflicts before writing.')}</p>
      <div class="btn-row">
        <input ref={inputRef} type="file" accept=".json,application/json" hidden onChange={e=>void pickFile(e)} aria-label={l('Выбрать файл резервной копии','Choose backup file')}/>
        <button type="button" class="btn" disabled={anyBusy} onClick={()=>inputRef.current?.click()}><IconUpload/>{l('Выбрать файл копии','Choose backup file')}</button>
        {staged&&<button type="button" class="btn primary" disabled={anyBusy} onClick={confirmRestore}>{restoreBusy?l('Восстановление…','Restoring…'):l('Восстановить данные','Restore data')}</button>}
        {staged&&<button type="button" class="btn" disabled={anyBusy} onClick={()=>{setStaged(null);setRestoreNote('');setRestoreError(false);}}>{l('Отмена','Cancel')}</button>}
      </div>
      {staged&&<p class="muted small">
        {staged.name} · {staged.preview.databases.map(db=>`${db.name} (${db.recordCount})`).join(', ')}
      </p>}
      {restoreNote&&<p role="status" class={`small ${restoreError?'warn':'muted'}`}>{restoreNote}</p>}
    </div>
  </section>;
}
