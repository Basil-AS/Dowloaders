import {useEffect,useState} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {fastKey,formatFastSession,normalizeFastSession,type FastSession} from '../../core/fast-listing';
import {probeFastTab} from '../../core/pipeline';
import type {FastProbe} from '../../core/fast-listing-content';
import {marketplaces,type MarketId} from '../../core/marketplaces';
import {deliverExport,deliveryLabel} from '../../core/export-delivery';
import {collectionFilename} from '../../core/collection-filename';
import {copyTextToClipboard} from '../../core/clipboard';
import {useConfirmDialog} from '../../ui/ConfirmDialog';

export function useFastSession(market:MarketId){
  const [session,setSession]=useState<FastSession|null|undefined>(undefined);
  useEffect(()=>{
    let alive=true,changed=false;const key=fastKey(market);setSession(undefined);
    const onChanged=(changes:Record<string,{newValue?:unknown}>,area:string)=>{
      if(area==='local'&&Object.hasOwn(changes,key)&&alive){changed=true;setSession(changes[key]?.newValue?normalizeFastSession(changes[key]!.newValue as FastSession):null);}
    };
    browser.storage.onChanged.addListener(onChanged);
    void browser.storage.local.get(key).then(r=>{if(alive&&!changed)setSession(r[key]?normalizeFastSession(r[key] as FastSession):null);},()=>{if(alive&&!changed)setSession(null);});
    return()=>{alive=false;browser.storage.onChanged.removeListener(onChanged);};
  },[market]);
  return session;
}
export function FastListingPanel({market,tabId,session,ru,format}:{market:MarketId;tabId:number|null|undefined;session:FastSession|null|undefined;ru:boolean;format:'json'|'md'}){
  const [probe,setProbe]=useState<FastProbe|null|undefined>(undefined),[busy,setBusy]=useState(false),[note,setNote]=useState('');
  const ask=useConfirmDialog(),l=(r:string,e:string)=>ru?r:e,shop=marketplaces[market].label;
  useEffect(()=>{
    let alive=true;setProbe(undefined);
    if(tabId==null){setProbe(null);return;}
    void probeFastTab(tabId).then(p=>{if(alive)setProbe(p);},()=>{if(alive)setProbe(null);});
    return()=>{alive=false;};
  },[tabId,market]);
  const valid=probe?.market===market,same=valid&&probe?.scopeHash===session?.scopeHash;
  const errors:Record<string,string>={STOP_FULL_RECORDING_FIRST:l('Сначала остановите полный сбор. Его данные сохранятся.','Stop full capture first. Its data is retained.'),
    OPEN_ORIGINAL_LISTING_OR_START_NEW:l('Откройте исходную выдачу или добавьте текущую к записи.','Open the original listing or append the current one.'),
    SOURCE_CHANGED:l('Выдача изменилась. Добавьте её к записи или вернитесь к исходной.','Listing changed. Append it or return to the original listing.'),
    PREVIOUS_SCAN_UNCONFIRMED:l('Предыдущий проход не подтверждён полностью; принятые товары сохранены.','Previous scan not fully confirmed; accepted products retained.'),
    SOURCE_CHANGED_OR_UNAVAILABLE:l('Исходная выдача недоступна.','Original listing unavailable.'),
    FINAL_SCAN_UNCONFIRMED:l('Последний проход не подтверждён; сохранена принятая часть.','Final scan unconfirmed; accepted results are retained.'),
    LISTING_ITEM_LIMIT:l('Достигнут лимит записи. Скачайте данные и начните новую.','Capture limit reached. Export and start a new capture.'),
    LISTING_STORAGE_LIMIT:l('Достигнут лимит хранилища записи.','Capture storage limit reached.')};
  const exportRows=async(s:FastSession,copy=false)=>{
    if(!s.rows.length)return;
    const data=formatFastSession(s,format,ru,shop);
    if(copy){await copyTextToClipboard(data);setNote(l('Скопировано','Copied'));return;}
    const name=collectionFilename({site:shop,items:s.rows.map(r=>({id:r.key,title:('title' in r.product?r.product.title:r.product.name)??r.key})),startedAt:s.startedAt},format,ru);
    setNote(deliveryLabel(await deliverExport(data,name,format),ru));
  };
  const command=async(action:string,replace=false,download=false)=>{
    setBusy(true);setNote('');
    try{
      const response=await browser.runtime.sendMessage({type:'fas/fast-'+action,market,tabId:action==='start'||action==='resume'||action==='append'?tabId:undefined,replace}) as {session?:FastSession|null;error?:string}|undefined;
      if(response?.error==='CONFIRM_REPLACE'){ask(l('Заменить предыдущую запись только выдачи?','Replace the previous listing-only capture?'),()=>void command(action,true));return;}
      if(!response||response.error)throw Error(response?.error??'BACKGROUND_UNAVAILABLE');
      if(download&&response.session)await exportRows(response.session);
    }catch(e){const code=String((e as Error).message??e);setNote(errors[code]??code);}
    finally{setBusy(false);}
  };
  const save=(copy=false)=>{if(!session)return;setBusy(true);void exportRows(session,copy).catch(e=>setNote(String(e))).finally(()=>setBusy(false));};
  return <section class="fast-listing-panel">
    <p class="muted small">{l('Только основные товары при прокрутке. Без запросов отдельных карточек.','Primary results while scrolling. No product-detail requests.')}</p>
    {!valid&&probe!==undefined&&<p class="muted small">{l('Откройте поиск, категорию или поддерживаемый каталог.','Open a search, category or supported catalog.')}</p>}
    {session?.active?<><p class="small">{l('Собрано','Collected')}: <b>{session.rows.length}</b> · {session.paused?l('Пауза','Paused'):l('Только выдача','Listing only')}</p>
      <div class="actions"><button class="btn primary" disabled={busy} onClick={()=>void command('stop',false,true)}>{l('Стоп и скачать','Stop and download')}</button>
      <button class="btn" disabled={busy||session.paused&&!same} onClick={()=>void command(session.paused?'resume':'pause')}>{session.paused?l('Продолжить','Resume'):l('Пауза','Pause')}</button></div>
    </>:<div class="actions"><button class="btn primary" disabled={busy||!valid||session===undefined} onClick={()=>void command('start')}>{l('Начать быстрый сбор','Start fast capture')}</button>
      {session&&same&&<button class="btn" disabled={busy} onClick={()=>void command('resume')}>{l('Продолжить запись','Resume capture')}</button>}</div>}
    {session&&valid&&(!same||tabId!==session.sourceTabId)&&<button class="btn" disabled={busy} onClick={()=>void command('append')}>{l('Добавить эту выдачу к записи','Append this listing')}</button>}
    {session&&!session.active&&<p class="muted small">{l('Сохранено товаров','Saved products')}: {session.rows.length}</p>}
    {session?.lastError&&<p class="warn small" role="status">{errors[session.lastError]??session.lastError}</p>}
    {!!session?.rows.length&&<div class="actions"><button class="btn" disabled={busy} onClick={()=>save()}>{l('Скачать собранное','Download collected')}</button><button class="btn" disabled={busy} onClick={()=>save(true)}>{l('Копировать','Copy')}</button>
      {!session.active&&<button class="link" disabled={busy} onClick={()=>ask(l('Удалить запись выдачи?','Delete listing-only capture?'),()=>void command('clear'))}>{l('Очистить запись','Clear recording')}</button>}</div>}
    {note&&<p role="status" class="muted small">{note}</p>}
  </section>;
}

