import {useEffect,useRef,useState} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {useConfirmDialog} from '../../ui/ConfirmDialog';
import {marketplaces} from '../../core/marketplaces';
import {RECOVERY_MARKETS,RECOVERY_REQUEST,RECOVERY_RESULT,parseRecoveryRequest,type RecoveryRequest,type RecoveryResult,type RecoveryScope,type RecoveryAction} from '../../core/recovery-model';
import {requestRecovery,abandonRecovery} from '../../core/recovery-runtime';
import {indexedDbBackupFilename,prepareIndexedDbBackup} from '../../core/indexeddb-backup';

export function RecoveryPanel({ru}:{ru:boolean}){
  const l=(r:string,e:string)=>ru?r:e,ask=useConfirmDialog(),lock=useRef(false);
  const [scope,setScope]=useState<RecoveryScope>('all'),[busy,setBusy]=useState(false);
  const [backupBusy,setBackupBusy]=useState(false),[backupNote,setBackupNote]=useState(''),[backupFile,setBackupFile]=useState<{url:string;name:string}|null>(null);
  const backupLock=useRef(false),backupUrl=useRef(''),alive=useRef(false);
  const [result,setResult]=useState<RecoveryResult|undefined>(),[pending,setPending]=useState<RecoveryRequest|null>(null);
  const [invalid,setInvalid]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    const read=()=>browser.storage.local.get([RECOVERY_REQUEST,RECOVERY_RESULT]).then(values=>{
      if(!live)return;
      const request=parseRecoveryRequest(values[RECOVERY_REQUEST]);
      setPending(request);setInvalid(values[RECOVERY_REQUEST]!==undefined&&!request);
      setResult(values[RECOVERY_RESULT] as RecoveryResult|undefined);
    },()=>{if(live)setError(l('Не удалось прочитать состояние восстановления.','Could not read recovery state.'));});
    const changed=(changes:Record<string,unknown>,area:string)=>{if(area==='local'&&(RECOVERY_REQUEST in changes||RECOVERY_RESULT in changes))void read();};
    browser.storage.onChanged.addListener(changed);void read();
    // Opening Settings wakes the background after a cold MV3 restart.
    void browser.runtime.sendMessage({type:'fas/recovery-status'}).then(()=>read(),()=>{});
    return()=>{live=false;browser.storage.onChanged.removeListener(changed);};
  },[ru]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(backupUrl.current)URL.revokeObjectURL(backupUrl.current);};},[]);
  const createBackup=async()=>{
    if(backupLock.current||busy||held)return;
    backupLock.current=true;setBackupBusy(true);setBackupFile(null);setBackupNote(l('Подготовка и проверка копии…','Preparing and verifying backup…'));
    try{
      const prepared=await prepareIndexedDbBackup();
      const url=URL.createObjectURL(new Blob([prepared.bytes.slice().buffer as ArrayBuffer],{type:'application/json'}));
      const name=indexedDbBackupFilename(prepared.createdAt);
      if(!alive.current){URL.revokeObjectURL(url);return;}
      if(backupUrl.current)URL.revokeObjectURL(backupUrl.current);
      backupUrl.current=url;setBackupFile({url,name});
      setBackupNote(l(`Проверена копия: ${prepared.databaseCount} баз, ${prepared.recordCount} записей. Скачивание начнётся после нажатия «Сохранить».`,`Verified backup: ${prepared.databaseCount} databases, ${prepared.recordCount} records. Click Save to download.`));
    }catch{
      if(alive.current)setBackupNote(l('Не удалось создать или проверить резервную копию. Данные не изменены.','Could not create or verify the backup. No data was changed.'));
    }finally{backupLock.current=false;if(alive.current)setBackupBusy(false);}
  };
  const run=async(action:RecoveryAction,target:RecoveryScope='all')=>{
    if(lock.current)return;lock.current=true;setBusy(true);setError('');
    try{await requestRecovery(action,target);}
    catch{setError(l('Не удалось перезапустить расширение. Отключите и включите его в браузере или повторите операцию.','Could not reload the extension. Disable and re-enable it in the browser or retry.'));lock.current=false;setBusy(false);}
  };
  const cancel=async()=>{
    if(lock.current)return;lock.current=true;setBusy(true);setError('');
    try{await abandonRecovery();}
    catch{setError(l('Не удалось отменить запрос.','Could not cancel request.'));lock.current=false;setBusy(false);}
  };
  const held=!!pending||invalid;
  const target=scope==='all'?l('все магазины','all stores'):marketplaces[scope].label;
  return <section id="recovery">
    <h2>{l('Восстановление и сброс','Recovery and reset')}</h2>
    <p class="muted small">{l('Если очередь зависла, кнопки не отвечают или состояние повреждено, начните с мягкого восстановления. Перезапуск прерывает незавершённые операции; вкладки сайтов не закрываются. После него снова откройте настройки.','If a queue is stuck, controls fail, or state is damaged, start with safe recovery. Reload interrupts unfinished operations without closing website tabs. Reopen settings afterwards.')}</p>
    <div class="setting stack">
      <span class="label">{l('Резервная копия локальных данных','Local data backup')}</span>
      <p class="hint">{l('Собирает существующие базы расширения в JSON, проверяет размеры и SHA-256 и ничего не изменяет. Базы читаются отдельно; активный сбор может продолжиться во время копирования.','Collects existing extension databases into JSON, verifies sizes and SHA-256, and changes no data. Databases are read separately; an active capture may continue while the backup is prepared.')}</p>
      <div class="ctl"><button class="btn" disabled={busy||held||backupBusy} onClick={()=>void createBackup()}>{backupBusy?l('Подготовка…','Preparing…'):l('Подготовить резервную копию','Prepare backup')}</button>
        {backupFile&&<a class="btn primary" href={backupFile.url} download={backupFile.name}>{l('Сохранить копию','Save backup')}</a>}</div>
      {backupNote&&<p role="status" class="muted small">{backupNote}</p>}
    </div>
    {held&&<div class="setting stack"><p role="status" class="warn small">{result?.status==='failed'||invalid?l('Восстановление не завершено. Часть изменений могла сохраниться. Сборщики заблокированы до повтора или отмены.','Recovery did not finish. Some changes may already be committed. Collectors are blocked until retry or cancellation.'):l('Запрос восстановления сохранён. Если расширение не перезапустилось, отключите и включите его в браузере.','Recovery request saved. If the extension did not reload, disable and re-enable it in the browser.')}{result?.error==='DATABASE'?' · '+l('Закройте другие страницы расширения.','Close other extension pages.'):''}</p>
      <div class="btn-row">{pending&&<button class="btn sm" disabled={busy} onClick={()=>ask(l('Повторить незавершённое восстановление?','Retry unfinished recovery?'),()=>void run(pending.action,pending.scope),l('Повторить','Retry'))}>{l('Повторить восстановление','Retry recovery')}</button>}
      <button class="btn sm" disabled={busy} onClick={()=>ask(l('Отменить оставшиеся действия? Уже удалённое не восстановится.','Cancel remaining actions? Already deleted data will not be restored.'),()=>void cancel(),l('Отменить запрос','Cancel request'))}>{l('Отменить запрос','Cancel request')}</button></div></div>}
    {!held&&result?.status==='done'&&<p class="small muted" role="status">{l('Последнее восстановление завершено','Last recovery completed')} · {l('остановлено','stopped')}: {result.stopped} · {l('удалено записей/ключей','removed records/keys')}: {result.removed}</p>}
    <div class="setting stack">
      <span class="label">{l('1. Мягкое восстановление','1. Safe recovery')}</span>
      <p class="hint">{l('Останавливает все записи, очищает зависшие индикаторы задач и перезапускает расширение. Товары, продавцы, очередь, файлы, настройки и история сохраняются.','Stops all recordings, clears stale task indicators and reloads the extension. Products, sellers, queues, files, settings and history are preserved.')}</p>
      <div class="ctl"><button class="btn primary" disabled={busy||held} onClick={()=>ask(l('Остановить все записи и перезапустить расширение без удаления данных?','Stop all recordings and reload without deleting data?'),()=>void run('stop'),l('Восстановить','Recover'),false)}>{l('Восстановить без потери данных','Recover without data loss')}</button></div>
    </div>
    <div class="setting stack">
      <label class="label" for="recovery-market">{l('2. Сброс записи и очереди','2. Reset recording and queue')}</label>
      <p class="hint">{l('Удаляет обе записи выбранного магазина (полный сбор и только выдача), даже если обычная очистка не работает. Остальные записи останавливаются, но не удаляются. Сначала скачайте нужные данные.','Deletes both recordings of the selected store (full and listing-only), even when ordinary clear fails. Other recordings are stopped but retained. Download needed data first.')}</p>
      <div class="btn-row"><select id="recovery-market" class="field" disabled={busy||held} value={scope} onChange={e=>setScope(e.currentTarget.value as RecoveryScope)}><option value="all">{l('Все магазины','All stores')}</option>{RECOVERY_MARKETS.map(m=><option key={m} value={m}>{marketplaces[m].label}</option>)}</select>
      <button class="btn sm danger" disabled={busy||held} onClick={()=>ask(l('Безвозвратно удалить товары и очереди: ','Permanently delete products and queues: ')+target+'?',()=>void run('clear',scope),l('Удалить и перезапустить','Delete and reload'))}>{l('Сбросить запись','Reset recording')}</button></div>
    </div>
    <div class="setting stack">
      <span class="label">{l('3. Сброс локальных данных','3. Reset local data')}</span>
      <p class="hint">{l('Удаляет записи всех магазинов, мониторинг цен с историей, подготовленные файлы, кэш страниц, журнал и историю экспортов. Не удаляет уже скачанные файлы, данные сайтов, настройки, токен GitHub и разрешения.','Deletes all store recordings, watched prices and their history, prepared files, page cache, diagnostic log and export history. Downloaded files, website data, settings, GitHub token and permissions are not removed.')}</p>
      <div class="ctl"><button class="btn sm danger" disabled={busy||held} onClick={()=>ask(l('Безвозвратно удалить все перечисленные локальные данные расширения? Проверьте, что важные записи и файлы уже скачаны.','Permanently delete all listed local extension data? Ensure important recordings and files are already downloaded.'),()=>void run('reset-local'),l('Удалить локальные данные','Delete local data'))}>{l('Сбросить локальные данные','Reset local data')}</button></div>
    </div>
    <p class="hint">{l('Восстановление не снимает известные ограничения запросов магазинов. Для сброса настроек используйте отдельную кнопку в разделе «Данные».','Recovery does not remove known marketplace request cooldowns. Use the separate Data section button to reset settings.')}</p>
    {busy&&<p role="status" class="muted small">{l('Запрос восстановления…','Requesting recovery…')}</p>}
    {error&&<p role="status" class="warn small">{error}</p>}
  </section>;
}
