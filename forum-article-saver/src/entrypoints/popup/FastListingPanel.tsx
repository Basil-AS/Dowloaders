import {subscribeRecording} from '../../ui/recording-subscription';
import {useEffect,useState,useRef} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {fastKey,formatFastSession,type FastSession} from '../../core/fast-listing';
import {readRecording,readRecordingSummary} from '../../core/recording-repository';
import {prepareFastRecording} from '../../core/fast-recording-export';
import type {RecordingState} from '../../core/recording-store';
import {probeFastTab} from '../../core/pipeline';
import type {FastProbe} from '../../core/fast-listing-content';
import {marketplaces,type MarketId} from '../../core/marketplaces';
import {deliverExport,deliveryLabel} from '../../core/export-delivery';
import {androidRuntime} from '../../core/platform-runtime';
import {copyTextToClipboard} from '../../core/clipboard';
import {useConfirmDialog} from '../../ui/ConfirmDialog';
import {verifiedExportCountLabel} from '../../ui/collection-export-status';
import {CollectionRecordingStrip} from '../../ui/CollectionRecordingStrip';

export function useFastSession(market:MarketId){
  const [session,setSession]=useState<RecordingState|null|undefined>(undefined);
  useEffect(()=>{const key=fastKey(market);setSession(undefined);return subscribeRecording(key,()=>readRecordingSummary(key),setSession,()=>setSession(null));},[market]);
  return session;
}
export function FastListingPanel({market,tabId,session,ru,format}:{market:MarketId;tabId:number|null|undefined;session:RecordingState|null|undefined;ru:boolean;format:'json'|'md'|'txt'|'toon'}){
  const [probeRevision,setProbeRevision]=useState(0);
  const [probe,setProbe]=useState<FastProbe|null|undefined>(undefined),[busy,setBusy]=useState(false),[note,setNote]=useState('');
  const [prepared,setPrepared]=useState<{url:string;name:string}|null>(null);
  const preparedUrl=useRef<string|null>(null),alive=useRef(true),inFlight=useRef(false);
  const clearPrepared=()=>{if(preparedUrl.current)URL.revokeObjectURL(preparedUrl.current);preparedUrl.current=null;setPrepared(null);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(preparedUrl.current)URL.revokeObjectURL(preparedUrl.current);};},[]);
  const ask=useConfirmDialog(),l=(r:string,e:string)=>ru?r:e,shop=marketplaces[market].label;
  useEffect(()=>{
    let live=true;setProbe(undefined);
    if(tabId==null){setProbe(null);return;}
    const timer=setTimeout(()=>{if(live)setProbe(null);},8000);
    void probeFastTab(tabId).then(p=>{clearTimeout(timer);if(live)setProbe(p);},()=>{clearTimeout(timer);if(live)setProbe(null);});
    return()=>{live=false;clearTimeout(timer);};
  },[tabId,market,probeRevision]);
  const valid=probe?.market===market,same=valid&&probe?.scopeHash===session?.scopeHash;
  const errors:Record<string,string>={STOP_FULL_RECORDING_FIRST:l('Сначала остановите полный сбор. Его данные сохранятся.','Stop full capture first. Its data is retained.'),
    OPEN_ORIGINAL_LISTING_OR_START_NEW:l('Откройте исходную выдачу или добавьте текущую к записи.','Open the original listing or append the current one.'),
    SOURCE_CHANGED:l('Выдача изменилась. Добавьте её к записи или вернитесь к исходной.','Listing changed. Append it or return to the original listing.'),
    PREVIOUS_SCAN_UNCONFIRMED:l('Предыдущий проход не подтверждён полностью; принятые товары сохранены.','Previous scan not fully confirmed; accepted products retained.'),
    SOURCE_CHANGED_OR_UNAVAILABLE:l('Исходная выдача недоступна.','Original listing unavailable.'),
    OPEN_A_SUPPORTED_LISTING:l('Откройте поддерживаемую выдачу.','Open a supported listing.'),
    SOURCE_TAB_UNAVAILABLE:l('Вкладка с выдачей недоступна.','Listing tab unavailable.'),
    SOURCE_TAB_CLOSED:l('Вкладка с выдачей закрыта. Запись приостановлена.','Listing tab closed. Capture paused.'),
    STORAGE_ERROR:l('Ошибка сохранения. Запись приостановлена.','Storage error. Capture paused.'),
    RECORDING_ALREADY_ACTIVE:l('Запись уже идёт.','Capture already active.'),
    NO_RECORDING:l('Нет записи для продолжения.','No capture to resume.'),
    EXPORT_AND_START_NEW_RECORDING:l('Скачайте запись и начните новую.','Export capture and start a new one.'),
    FINAL_SCAN_UNCONFIRMED:l('Последний проход не подтверждён; сохранена принятая часть.','Final scan unconfirmed; accepted results are retained.'),
    LISTING_ITEM_LIMIT:l('Достигнут лимит записи. Скачайте данные и начните новую.','Capture limit reached. Export and start a new capture.'),
    LISTING_STORAGE_LIMIT:l('Достигнут лимит хранилища записи.','Capture storage limit reached.'),
    EMPTY_RECORDING:l('В записи пока нет товаров.','No products in the recording.'),
    BACKGROUND_UNAVAILABLE:l('Не удалось связаться с фоновым обработчиком. Повторите действие.','Could not reach the background handler. Retry.'),
    RECORDING_STORAGE_EXPORT_CHANGED:l('Запись изменилась во время экспорта. Приостановите сбор и повторите скачивание.','Recording changed during export. Pause capture and retry.')};
  const exportRows=async(id:string,copy=false,manual=false)=>{
    if(copy){
      const value=await readRecording<FastSession>(fastKey(market));
      if(!value||value.id!==id)throw Error('RECORDING_STORAGE_EXPORT_CHANGED');
      if(!value.rows.length)throw Error('EMPTY_RECORDING');
      await copyTextToClipboard(formatFastSession(value,format,ru,shop));setNote(l('Скопировано','Copied'));return;
    }
    setNote(l('Подготовка файла…','Preparing file…'));
    const {data,name,manifest}=await prepareFastRecording(market,id,format,ru);
    const mobile=await androidRuntime();
    if(!mobile){
      if(!alive.current)return;
      const blob=data instanceof Blob?data:new Blob([data],{type:format==='toon'?'text/toon;charset=utf-8':format==='json'?'application/json':format==='txt'?'text/plain':'text/markdown'});
      const url=URL.createObjectURL(blob);
      if(preparedUrl.current)URL.revokeObjectURL(preparedUrl.current);
      preparedUrl.current=url;setPrepared({url,name});
      // Keep a real save link for both a stopped recording and repeated export.
      // A direct browser download may be suppressed after async serialization.
      const countNote=(format==='json'||format==='toon')&&manifest?verifiedExportCountLabel(manifest,ru):'';
      if(!manual){const delivery=deliveryLabel(await deliverExport(blob,name,format,false),ru);setNote([countNote,delivery].filter(Boolean).join(' · '));}
      else setNote(countNote||l('Файл готов','File ready'));
      return;
    }
    const delivery=deliveryLabel(await deliverExport(data,name,format,true),ru),countNote=(format==='json'||format==='toon')&&manifest?verifiedExportCountLabel(manifest,ru):'';
    setNote([countNote,delivery].filter(Boolean).join(' · '));
  };
  const command=async(action:string,replace=false,download=false)=>{
    if(inFlight.current)return;inFlight.current=true;
    clearPrepared();setBusy(true);setNote('');
    try{
      const response=await browser.runtime.sendMessage({type:'fas/fast-'+action,market,tabId:action==='start'||action==='resume'||action==='append'?tabId:undefined,replace}) as {summary?:RecordingState|null;error?:string}|undefined;
      if(response?.error==='CONFIRM_REPLACE'){ask(l('Заменить предыдущую запись только выдачи?','Replace the previous listing-only capture?'),()=>void command(action,true));return;}
      if(!response||response.error)throw Error(response?.error??'BACKGROUND_UNAVAILABLE');
      if(download&&response.summary)await exportRows(response.summary.id);
    }catch(e){const code=String((e as Error).message??e);setNote(errors[code]??code);}
    finally{inFlight.current=false;if(alive.current)setBusy(false);}
  };
  const save=(copy=false)=>{
    if(!session||inFlight.current)return;inFlight.current=true;setBusy(true);
    clearPrepared();setNote(l('Подготовка файла…','Preparing file…'));void exportRows(session.id,copy,true).catch(e=>{const code=String((e as Error).message??e);if(alive.current)setNote(errors[code]??code);}).finally(()=>{inFlight.current=false;if(alive.current)setBusy(false);});
  };
  return <section class="fast-listing-panel">
    {probe===undefined?<div class="page-state-bar" data-state="checking"><i class="state-dot" aria-hidden="true"/><span>{l('Проверка выдачи…','Checking listing…')}</span></div>
      :valid?<div class="page-state-bar" data-state="ready"><i class="state-dot" aria-hidden="true"/><span>{l('Выдача готова · прокручивайте страницу','Listing ready · scroll to collect')}</span></div>
      :<div class="fast-probe-retry"><div class="page-state-bar" data-state="empty"><i class="state-dot" aria-hidden="true"/><span>{l('Выдача не распознана','Listing not detected')}</span></div><button class="btn" disabled={busy} onClick={()=>setProbeRevision(v=>v+1)}>{l('Повторить проверку','Retry detection')}</button></div>}
    {session?.active?<CollectionRecordingStrip lang={ru?'ru':'en'} items={session.rowCount} paused={!!session.paused} busy={busy}
      toggleDisabled={session.paused&&!same}
      subtitle={`${l('Собрано','Collected')}: ${session.rowCount} · ${session.paused?l('Пауза','Paused'):l('Только выдача','Listing only')}`}
      onToggle={()=>void command(session.paused?'resume':'pause')} onStop={()=>void command('stop',false,true)}/>
    :<div class="actions"><button class="btn primary" disabled={busy||!valid||session===undefined} onClick={()=>void command('start')}>{l('Начать быстрый сбор','Start fast capture')}</button>
      {session&&same&&<button class="btn" disabled={busy} onClick={()=>void command('resume')}>{l('Продолжить запись','Resume capture')}</button>}</div>}
    {session&&valid&&(!same||tabId!==session.sourceTabId)&&<button class="btn" disabled={busy} onClick={()=>void command('append')}>{l('Добавить эту выдачу к записи','Append this listing')}</button>}
    {session&&!session.active&&<p class="muted small">{l('Сохранено товаров','Saved products')}: {session.rowCount}</p>}
    {session?.lastError&&<p class="warn small" role="status">{errors[session.lastError]??session.lastError}</p>}
    {!!session?.rowCount&&<div class="actions"><button class="btn" disabled={busy} onClick={()=>save()}>{l('Скачать собранное','Download collected')}</button><button class="btn" disabled={busy} onClick={()=>save(true)}>{l('Копировать','Copy')}</button>
      {!session.active&&<button class="link" disabled={busy} onClick={()=>ask(l('Удалить запись выдачи?','Delete listing-only capture?'),()=>void command('clear'))}>{l('Очистить запись','Clear recording')}</button>}</div>}
    {prepared&&<a class="btn primary prepared-listing-file" download={prepared.name} href={prepared.url}>{l('Сохранить файл','Save file')} · {prepared.name.split('.').pop()?.toUpperCase()}</a>}
    {note&&<p role="status" class="muted small">{note}</p>}
  </section>;
}

