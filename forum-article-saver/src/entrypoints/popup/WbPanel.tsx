import {CommerceCardActions} from '../../ui/CommerceCardActions';
import {subscribeRecording} from '../../ui/recording-subscription';
import { prepareWbExport } from '../../core/wb-export';
import {useMarketDownload} from '../../ui/use-market-download';
import { exportRate } from '../../core/customs-export-rate';
import { MobileQueue } from './MobileQueue';
import { androidRuntime } from '../../core/platform-runtime';
import { collectionMode,type QueueMode } from '../../core/mobile-queue';
import { useEffect,useMemo,useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { WB_ORIGINS,formatWb,type WbCapture } from '../../core/wildberries';
import { getWbSession,summarizeWb,type WbSession } from '../../core/wildberries-session';
import { readWbTab } from '../../core/pipeline';
import { WatchButton } from '../../ui/WatchButton';
import { CustomsPreview } from '../../ui/CustomsPreview';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { copyTextToClipboard } from '../../core/clipboard';
import { formatCompactProduct, formatCompactProductForAi } from '../../core/compact-product';
import { CollectionRecordingStrip } from '../../ui/CollectionRecordingStrip';
import type { Lang } from '../../core/types';
interface Props{tabId:number|null|undefined;lang:Lang;format:'md'|'json'|'toon';onFormat:(f:'md'|'json'|'toon')=>void}
export function WbPanel({tabId,lang,format,onFormat}:Props){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e,ask=useConfirmDialog();
  const [page,setPage]=useState<WbCapture|null|undefined>(undefined);
  const [session,setSession]=useState<WbSession|null>(null);
  const [working,setBusy]=useState(false),[status,setStatus]=useState(''),[listing,setListing]=useState(true);
  const {exporting,downloadRecording,downloadPage}=useMarketDownload('wb',format,ru,setStatus);
  const busy=working||exporting;
  const [prepared,setPrepared]=useState<string|null>(null);
  const [mobile,setMobile]=useState(false),[mobileMode,setMobileMode]=useState<QueueMode>('guided');
  useEffect(()=>{void androidRuntime().then(setMobile);},[]);
  const read=async(expand=false)=>{
    if(tabId==null)return null;
    const r=await readWbTab(tabId,true,undefined,expand);
    if(!r.capture)throw Error(r.error??'DETAILS_MISSING');
    return r.capture;
  };
  useEffect(()=>{
    let live=true;setPage(undefined);setStatus('');
    void read().then(p=>{if(live)setPage(p);},e=>{if(live){setPage(null);setStatus(String(e));}});
    return()=>{live=false;};
  },[tabId]);
  useEffect(()=>subscribeRecording('wbSession',getWbSession,s=>{setSession(s);if(s?.active)setListing(s.includeListing);},()=>setStatus(l('Не удалось прочитать запись','Could not read recording'))),[]);
  const p=page?.kind==='product'?page.products[0]:undefined,seller=page?.sellers[0];
  const progress=useMemo(()=>session?summarizeWb(session):null,[session]);
  const download=(value:WbCapture|WbSession)=>'active' in value?downloadRecording(value.id):downloadPage(()=>prepareWbExport(value,format,ru));
  const mobileTasks=useMemo(()=>{if(!mobile||!session?.active)return [];const titles=new Map(session.products.map(p=>[p.url,p.title]));return session.tasks.map(t=>({...t,title:titles.get(t.url)}));},[mobile,session]);
  const copyCurrent=async(forAi=false)=>{
    if(!page)return;
    setBusy(true);setPrepared(null);
    try{
      const value=p?(forAi?formatCompactProductForAi:formatCompactProduct)(p,{ru,provider:'wb'}):formatWb(page.products,page.sellers,format,undefined,await exportRate(page.products));
      try{await copyTextToClipboard(value);setStatus(l('Скопировано','Copied'));}
      catch{setPrepared(value);setStatus(l('Текст готов. Нажмите «Копировать готовый текст».','Text prepared. Tap Copy prepared text.'));}
    }catch(e){setStatus(String(e));}finally{setBusy(false);}
  };
  const command=async(type:string,extra:Record<string,unknown>={})=>{
    setBusy(true);setStatus('');
    try{
      const r=await browser.runtime.sendMessage({type,tabId:tabId??undefined,...(type==='fas/wb-stop'?{sessionId:session?.id}:{}),...extra}) as {session?:WbSession|null;error?:string}|undefined;
      if(!r||r.error)throw Error(r?.error??'MESSAGING');
      if(r.session!==undefined)setSession(r.session);
      if(type==='fas/wb-stop'&&r.session)await download(r.session);
    }catch(e){setStatus(String(e));}finally{setBusy(false);}
  };
  const start=async(replace:boolean)=>{
    try{if(!await browser.permissions.request({origins:WB_ORIGINS})){setStatus(l('Разрешите доступ к WB','Allow WB access'));return;}
    await command('fas/wb-start',{includeListing:listing,replace,mobileMode});}catch(e){setStatus((e as Error).message??String(e));}
  };
  const begin=()=>{
    if(session?.products.length||session?.sellers.length)ask(l('Предыдущая запись будет удалена. Начать новую?','Replace the previous recording?'),()=>void start(true),l('Заменить','Replace'));
    else void start(false);
  };
  const stop=()=>{
    const action=()=>void command('fas/wb-stop');
    if(progress&&(progress.pending||progress.failed))ask(l('Не все карточки обработаны. Скачать неполный результат?','Export unfinished results?'),action,l('Остановить','Stop'),false);
    else action();
  };
  return <>
    {page===undefined&&<div class="page-state-bar" data-state="checking"><i class="state-dot" aria-hidden="true"/><span>{l('Проверка страницы…','Checking page…')}</span></div>}
    {page===null&&<div class="page-state-bar" data-state="empty"><i class="state-dot" aria-hidden="true"/><span>{l('Карточка ещё не загрузилась','Page not loaded yet')}</span></div>}
    {p&&<><h3>{p.title}</h3><CustomsPreview product={p} ru={ru}/>
      <p class="muted small">{[p.discountPercent!=null?'−'+p.discountPercent+'%':'',p.rating!=null?'★ '+p.rating:'',p.ratingsCount!=null?p.ratingsCount+' '+l('оценок','ratings'):'',p.delivery??'',p.warehouse??''].filter(Boolean).join(' · ')}</p>
      <WatchButton product={p} ru={ru} tabId={tabId} onRead={value=>{if("walletPrice" in value)setPage(prev=>prev?{...prev,products:prev.products.map(p=>p.id===value.id?value:p)}:prev);}}/>
      <details class="ozon-meta"><summary>{l('Характеристики и описание','Details and description')} ({p.characteristics.length})</summary>
        {p.detailsLevel!=='expanded'&&<button class="link" disabled={busy} onClick={()=>{setBusy(true);void read(true).then(setPage,e=>setStatus(String(e))).finally(()=>setBusy(false));}}>{l('Раскрыть полные характеристики','Open full details')}</button>}
        {p.characteristics.map(c=><p key={c.name} class="small">{c.name}: {c.values.join('; ')}</p>)}
        {p.description&&<p class="small">{p.description}</p>}
      </details></>}
    {seller&&<details class="ozon-meta"><summary>{seller.name} {seller.rating!=null?' · ★ '+seller.rating:''}</summary>
      <p class="muted small">{[seller.ratingsCount!=null?seller.ratingsCount.toLocaleString()+' '+l('оценок','ratings'):'',seller.soldCount!=null?seller.soldCount.toLocaleString()+' '+l('продано','sold'):'',seller.buyoutPercent!=null?seller.buyoutPercent+'% '+l('выкуп','buyout'):'',seller.tenure??'',seller.premium?l('Премиум','Premium'):''].filter(Boolean).join(' · ')}</p>
      <button class="link" onClick={()=>void browser.tabs.create({url:seller.url})}>{l('Открыть продавца','Open seller')}</button></details>}
    {page&&page.kind!=='product'&&<div class="page-state-bar" data-state="ready"><i class="state-dot" aria-hidden="true"/><span>{page.catalog==='store'?l('Каталог продавца','Seller catalog'):page.catalog==='brand'?l('Бренд','Brand'):page.catalog==='category'?l('Категория','Category'):l('Поиск','Search')} · {l('товаров: ','items: ')}{page.products.length}</span></div>}
    <CommerceCardActions ru={ru} busy={busy} disabled={!page} download={p?undefined:()=>{if(page)void download(page);}} copy={()=>void copyCurrent()} ai={p?()=>void copyCurrent(true):undefined}/>
    {session?.active?<>
      <CollectionRecordingStrip lang={lang} items={session.products.length} queued={progress?.pending??0} paused={!!session.paused} busy={busy}
        onToggle={()=>void command(session.paused?'fas/wb-resume':'fas/wb-pause')} onStop={stop}/>
      <div class="actions"><button class="btn" disabled={busy} onClick={()=>void command('fas/wb-add')}>{l('Добавить страницу','Add page')}</button></div>
    </>:<div class="actions">
      <button class="btn primary" disabled={busy||!page} onClick={begin}>{l('Начать запись','Start recording')}</button>
      {progress&&(progress.pending||progress.failed)>0&&<button class="btn" disabled={busy} onClick={()=>void command('fas/wb-resume')}>{l('Продолжить / повторить','Resume / retry')}</button>}
      {session&&<button class="btn" disabled={busy} onClick={()=>void download(session)}>{l('Скачать запись','Download recording')}</button>}
      {session&&<button class="link" disabled={busy} onClick={()=>ask(l('Удалить собранные товары, продавцов и очередь?','Delete products, sellers and queue?'),()=>void command('fas/wb-clear'))}>{l('Очистить запись','Clear recording')}</button>}
    </div>}
    {!session?.active&&<label class="small"><input type="checkbox" checked={listing} onChange={e=>setListing(e.currentTarget.checked)}/> {l('Собирать карточки из каталогов','Collect catalog product details')}</label>}
    {mobile&&<MobileQueue market="Wildberries" mode={collectionMode(true,session?.active?session.mobileMode:mobileMode)} changeMode={mode=>{setMobileMode(mode);if(session?.active)void command('fas/wb-mode',{mobileMode:mode});}} tasks={mobileTasks} tabId={tabId} current={page?.pageKey} paused={session?.paused} ru={ru} busy={busy}/>}
    <button class="btn" disabled={busy} onClick={()=>{setBusy(true);void read().then(async value=>{setPage(value);if(session?.active)await command('fas/wb-add');},e=>setStatus(String(e))).finally(()=>setBusy(false));}}>{l('Обновить данные','Refresh data')}</button>
    {progress&&<p class="small muted">{l('Карточки прочитаны: ','Products read: ')}<b>{progress.productsRead}/{progress.discovered}</b> · {l('Расширенные: ','Expanded: ')}{progress.expanded} · {l('Продавцы: ','Sellers: ')}{progress.storesRead}<br/>
      {l('Ожидают: ','Pending: ')}{progress.pending} · {l('Ошибки: ','Errors: ')}{progress.failed} · {progress.phase==='paused'?l('Пауза','Paused'):progress.phase==='collecting'?l('Сбор','Collecting'):progress.phase==='stopped'?l('Остановлено','Stopped'):l('Ожидание','Waiting')}
      {progress.lastError&&<span> · {progress.lastError==='ANDROID_FOREGROUND_REQUIRED'?l('Очередь сохранена. Открывайте карточки в браузере.','Queue retained. Open cards in the browser.'):progress.lastError}</span>}</p>}
    {prepared!==null&&<button class="btn" onClick={()=>void copyTextToClipboard(prepared).then(()=>{setPrepared(null);setStatus(l('Скопировано','Copied'));},e=>setStatus(String(e)))}>{l('Копировать готовый текст','Copy prepared text')}</button>}
    {status&&<p class="small muted" role="status">{status}</p>}
  </>;
}
