import {useEffect,useRef,useState} from 'preact/hooks';
import {indexedDbBackupFilename,prepareIndexedDbBackup} from '../../core/indexeddb-backup';

export function BackupPanel({ru}:{ru:boolean}){
  const l=(r:string,e:string)=>ru?r:e;
  const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[file,setFile]=useState<{url:string;name:string}|null>(null);
  const lock=useRef(false),urlRef=useRef(''),alive=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(urlRef.current)URL.revokeObjectURL(urlRef.current);};},[]);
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
      setNote(l(`Проверена копия: ${prepared.databaseCount} баз, ${prepared.recordCount} записей. Нажмите «Сохранить».`,`Verified backup: ${prepared.databaseCount} databases, ${prepared.recordCount} records. Click Save.`));
    }catch{
      if(alive.current)setNote(l('Не удалось создать или проверить резервную копию. Данные не изменены.','Could not create or verify the backup. No data was changed.'));
    }finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  return <section class="backup-panel" aria-labelledby="backup-title">
    <h3 id="backup-title">{l('Кэш и данные','Cache and data')}</h3>
    <div class="setting stack">
      <span class="label">{l('Резервная копия','Backup')}</span>
      <p class="hint">{l('Экспорт существующих локальных баз IndexedDB. Копирование проверяет размеры и SHA-256 и ничего не изменяет. Базы читаются отдельно; активный сбор может продолжиться во время подготовки.','Export existing local IndexedDB databases. The snapshot verifies sizes and SHA-256 without changing data. Databases are read separately; an active capture may continue while it is prepared.')}</p>
      <div class="btn-row">
        <button type="button" class="btn" disabled={busy} onClick={()=>void create()}>{busy?l('Подготовка…','Preparing…'):l('Создать резервную копию','Create backup')}</button>
        {file&&<a class="btn primary" href={file.url} download={file.name}>{l('Сохранить копию','Save backup')}</a>}
      </div>
      {note&&<p role="status" class="muted small">{note}</p>}
    </div>
  </section>;
}
