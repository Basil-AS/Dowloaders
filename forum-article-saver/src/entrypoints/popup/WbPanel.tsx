import { exportMarket } from '../../core/market-export';
import { exportRate } from '../../core/customs-export-rate';
import { MobileQueue } from './MobileQueue';
import { androidRuntime } from '../../core/platform-runtime';
import { collectionMode,type QueueMode } from '../../core/mobile-queue';
import { useEffect,useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { WB_ORIGINS,formatWb,type WbCapture } from '../../core/wildberries';
import { getWbSession,summarizeWb,type WbSession } from '../../core/wildberries-session';
import { readWbTab } from '../../core/pipeline';
import { WatchButton } from '../../ui/WatchButton';
import { CustomsPreview } from '../../ui/CustomsPreview';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { deliveryLabel } from '../../core/export-delivery';
import { copyTextToClipboard } from '../../core/clipboard';
import { formatCompactProduct, formatCompactProductForAi } from '../../core/compact-product';
import type { Lang } from '../../core/types';
interface Props{tabId:number|null|undefined;lang:Lang;format:'md'|'json';onFormat:(f:'md'|'json')=>void}
export function WbPanel({tabId,lang,format,onFormat}:Props){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e,ask=useConfirmDialog();
  const [page,setPage]=useState<WbCapture|null|undefined>(undefined);
  const [session,setSession]=useState<WbSession|null>(null);
  const [busy,setBusy]=useState(false),[status,setStatus]=useState(''),[listing,setListing]=useState(true);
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
  useEffect(()=>{
    let live=true;
    const apply=(s:WbSession|null)=>{if(live){setSession(s);if(s?.active)setListing(s.includeListing);}};
    void getWbSession().then(apply,()=>{});
    const changed=(changes:Record<string,{newValue?:unknown}>,area:string)=>{if(area==='local'&&changes.wbSession)apply((changes.wbSession.newValue as WbSession|undefined)??null);};
    browser.storage.onChanged.addListener(changed);
    return()=>{live=false;browser.storage.onChanged.removeListener(changed);};
  },[]);
  const p=page?.kind==='product'?page.products[0]:undefined,seller=page?.sellers[0];
  const progress=session?summarizeWb(session):null;
  const download=(value:WbCapture|WbSession)=>{
    void exportMarket('Wildberries',value,format,ru,item=>({title:item.title,id:item.id,categories:item.categories?.map(c=>c.name)}),
      rate=>formatWb(value.products,value.sellers,format,'active' in value?summarizeWb(value):undefined,rate)).then(result=>setStatus(deliveryLabel(result,ru)),e=>setStatus(String(e)));
  };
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
      const r=await browser.runtime.sendMessage({type,tabId:tabId??undefined,...extra}) as {session?:WbSession|null;error?:string}|undefined;
      if(!r||r.error)throw Error(r?.error??'MESSAGING');
      if(r.session!==undefined)setSession(r.session);
      if(type==='fas/wb-stop'&&r.session)download(r.session);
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
    {page===undefined&&<p class="muted small">{l('Чтение страницы…','Reading page…')}</p>}
    {page===null&&<p class="muted small">{l('Карточка ещё не загрузилась.','The page has not loaded yet.')}</p>}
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
    {page&&page.kind!=='product'&&<p class="muted small">{page.catalog==='store'?l('Каталог продавца','Seller catalog'):page.catalog==='brand'?l('Бренд','Brand'):page.catalog==='category'?l('Категория','Category'):l('Поиск','Search')} · {l('товаров: ','items: ')}{page.products.length}</p>}
    <div class="actions">
      <button class="btn" disabled={!page||busy} onClick={()=>{if(page)download(page);}}>{l('Скачать','Download')}</button>
      <button class="btn" disabled={!page||busy} onClick={()=>void copyCurrent()}>{l('Копировать','Copy')}</button>
      {p&&<button class="btn" disabled={busy} onClick={()=>void copyCurrent(true)}>{l('Для ИИ','For AI')}</button>}
    </div>
    {!session?.active&&<label class="small"><input type="checkbox" checked={listing} onChange={e=>setListing(e.currentTarget.checked)}/> {l('Собирать карточки из каталогов','Collect catalog product details')}</label>}
    {mobile&&<MobileQueue market="Wildberries" mode={collectionMode(true,session?.active?session.mobileMode:mobileMode)} changeMode={mode=>{setMobileMode(mode);if(session?.active)void command('fas/wb-mode',{mobileMode:mode});}} tasks={session?.active?session.tasks.map(t=>({...t,title:session.products.find(p=>p.url===t.url)?.title})):[]} tabId={tabId} current={page?.pageKey} paused={session?.paused} ru={ru} busy={busy}/>}
    <button class="btn" disabled={busy} onClick={()=>{setBusy(true);void read().then(async value=>{setPage(value);if(session?.active)await command('fas/wb-add');},e=>setStatus(String(e))).finally(()=>setBusy(false));}}>{l('Обновить данные','Refresh data')}</button>
    {session?.active?<div class="actions">
      <button class="btn primary" disabled={busy} onClick={stop}>{l('Стоп и скачать','Stop and download')}</button>
      <button class="btn" disabled={busy} onClick={()=>void command(session.paused?'fas/wb-resume':'fas/wb-pause')}>{session.paused?l('Продолжить / повторить','Resume / retry'):l('Пауза','Pause')}</button>
      <button class="btn" disabled={busy} onClick={()=>void command('fas/wb-add')}>{l('Добавить страницу','Add page')}</button>
    </div>:<div class="actions">
      <button class="btn primary" disabled={busy||!page} onClick={begin}>{l('Начать запись','Start recording')}</button>
      {progress&&(progress.pending||progress.failed)>0&&<button class="btn" disabled={busy} onClick={()=>void command('fas/wb-resume')}>{l('Продолжить / повторить','Resume / retry')}</button>}
      {session&&<button class="btn" onClick={()=>download(session)}>{l('Скачать запись','Download recording')}</button>}
      {session&&<button class="link" disabled={busy} onClick={()=>ask(l('Удалить собранные товары, продавцов и очередь?','Delete products, sellers and queue?'),()=>void command('fas/wb-clear'))}>{l('Очистить запись','Clear recording')}</button>}
    </div>}
    {progress&&<p class="small muted">{l('Карточки прочитаны: ','Products read: ')}<b>{progress.productsRead}/{progress.discovered}</b> · {l('Расширенные: ','Expanded: ')}{progress.expanded} · {l('Продавцы: ','Sellers: ')}{progress.storesRead}<br/>
      {l('Ожидают: ','Pending: ')}{progress.pending} · {l('Ошибки: ','Errors: ')}{progress.failed} · {progress.phase==='paused'?l('Пауза','Paused'):progress.phase==='collecting'?l('Сбор','Collecting'):progress.phase==='stopped'?l('Остановлено','Stopped'):l('Ожидание','Waiting')}
      {progress.lastError&&<span> · {progress.lastError==='ANDROID_FOREGROUND_REQUIRED'?l('Очередь сохранена. Открывайте карточки в браузере.','Queue retained. Open cards in the browser.'):progress.lastError}</span>}</p>}
    {prepared!==null&&<button class="btn" onClick={()=>void copyTextToClipboard(prepared).then(()=>{setPrepared(null);setStatus(l('Скопировано','Copied'));},e=>setStatus(String(e)))}>{l('Копировать готовый текст','Copy prepared text')}</button>}
    {status&&<p class="small muted" role="status">{status}</p>}
  </>;
}
