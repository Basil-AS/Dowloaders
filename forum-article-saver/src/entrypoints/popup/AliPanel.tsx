import { exportMarket } from '../../core/market-export';
import { MobileQueue } from './MobileQueue';
import { androidRuntime } from '../../core/platform-runtime';
import { collectionMode,type QueueMode } from '../../core/mobile-queue';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { CustomsPreview } from '../../ui/CustomsPreview';
import { WatchButton } from '../../ui/WatchButton';
import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { ALI_ORIGINS, aliListingSource, formatAli, completeAliProduct, type AliCapture, type AliFormat } from '../../core/aliexpress';
import { getAliSession, summarizeAli, type AliSession } from '../../core/aliexpress-session';
import { readAliTab, revealAliDetails } from '../../core/pipeline';
import { deliveryLabel } from '../../core/export-delivery';
import { copyTextToClipboard } from '../../core/clipboard';
import { formatCompactProduct, formatCompactProductForAi } from '../../core/compact-product';
import type { Lang } from '../../core/types';
interface Props {tabId:number|null|undefined;lang:Lang;format:AliFormat;onFormat:(f:AliFormat)=>void}
export function AliPanel({tabId,lang,format,onFormat}:Props){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  const ask=useConfirmDialog();
  const [page,setPage]=useState<AliCapture|null|undefined>(undefined);
  const [session,setSession]=useState<AliSession|null>(null);
  const [includeListing,setIncludeListing]=useState(true);
  const [mobile,setMobile]=useState(false),[mobileMode,setMobileMode]=useState<QueueMode>('guided');
  useEffect(()=>{void androidRuntime().then(setMobile);},[]);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const [prepared,setPrepared]=useState<string|null>(null);
  const rub=(n:number|null|undefined)=>n==null?'—':n.toLocaleString(ru?'ru-RU':'en-US')+' ₽';
  const num=(n:number|null|undefined)=>n==null?'—':n.toLocaleString(ru?'ru-RU':'en-US');
  const read=async(loadStore=false)=>typeof tabId==='number'?readAliTab(tabId,true,undefined,loadStore):null;
  useEffect(()=>{
    let alive=true;setPage(undefined);setStatus('');
    void read().then(p=>{if(alive)setPage(p);},e=>{if(alive){setPage(null);setStatus(String((e as Error).message??e));}});
    return()=>{alive=false;};
  },[tabId]);
  useEffect(()=>{
    let alive=true;
    const apply=(s:AliSession|null)=>{if(alive){setSession(s);if(s?.active)setIncludeListing(s.includeListing);}};
    void getAliSession().then(apply,()=>{});
    const changed=(changes:Record<string,{newValue?:unknown}>,area:string)=>{if(area==='local'&&changes.aliSession)apply((changes.aliSession.newValue as AliSession|undefined)??null);};
    browser.storage.onChanged.addListener(changed);
    return()=>{alive=false;browser.storage.onChanged.removeListener(changed);};
  },[]);
  const download=(p:AliCapture|AliSession)=>{
    void exportMarket('AliExpress',p,format,ru,item=>({title:item.title,id:item.id,categories:item.breadcrumbs}),
      rate=>formatAli(p.products,p.sellers,format,'active' in p?summarizeAli(p as AliSession):undefined,rate))
      .then(result=>setStatus(deliveryLabel(result,ru)),e=>setStatus(String(e)));
  };
  const command=async(type:string,extra:Record<string,unknown>={})=>{
    setBusy(true);setStatus('');
    try{
      const r=await browser.runtime.sendMessage({type,tabId:typeof tabId==='number'?tabId:undefined,...extra}) as {session?:AliSession|null;error?:string}|undefined;
      if(!r)throw Error(l('Фоновый обработчик недоступен','Background unavailable'));
      if(r.error)throw Error(r.error);const next=r.session??null;setSession(next);
      if(type==='fas/ali-stop'&&next&&(next.products.length||next.sellers.length))download(next);
    }catch(e){setStatus(String((e as Error).message??e));}
    finally{setBusy(false);}
  };
  const begin=async(replace:boolean)=>{
    try{
      if(!(await browser.permissions.request({origins:ALI_ORIGINS})))throw Error(l('Нет доступа к AliExpress','AliExpress access denied'));
      await command('fas/ali-start',{replace,includeListing,mobileMode});
    }catch(e){setStatus(String((e as Error).message??e));}
  };
  const start=()=>{
    const replace=!!(session?.products.length||session?.sellers.length);
    if(replace)ask(l('Предыдущая запись будет удалена. Начать новую?','The previous recording will be deleted. Start a new one?'),()=>void begin(true),l('Заменить','Replace'));
    else void begin(false);
  };
  const current=async(action:'copy'|'ai'|'download'|'refresh'|'details')=>{
    setBusy(true);setStatus('');setPrepared(null);
    try{
      if(action==='details'&&typeof tabId==='number'){
        await revealAliDetails(tabId);
        await new Promise(resolve=>setTimeout(resolve,1200));
      }
      const c=(action==='copy'||action==='ai')&&page?.kind==='product'?page:await read(action==='details'&&!session?.active);setPage(c);
      if(!c||(!c.products.length&&!c.sellers.length))throw Error(l('Данные ещё не загружены','No loaded public data'));
      if(action==='copy'||action==='ai'){
        const product=c.kind==='product'?c.products[0]:undefined;
        if(!product)throw Error(l('Карточка товара не распознана','Product not detected'));
        const seller=c.sellers.find(s=>s.storeId===product.storeId);
        const v=(action==='ai'?formatCompactProductForAi:formatCompactProduct)(product,{ru,provider:'ali',sellerName:seller?.name});
        try{await copyTextToClipboard(v);setStatus(l('Скопировано','Copied'));}catch{setPrepared(v);}
      }else if(action==='download')download(c);
      else {
        if(session?.active)await command('fas/ali-add');
        if(c.storeEnrichment==='rate-limited')setStatus(l('AliExpress ограничил запросы к магазину. Откройте магазин вручную.','AliExpress limited store requests. Open the store manually.'));
        else if(c.storeEnrichment==='unavailable')setStatus(l('Данные магазина не загрузились. Откройте магазин вручную.','Store details unavailable. Open the store manually.'));
        else setStatus(l('Данные обновлены','Data refreshed'));
      }
    }catch(e){setStatus(String((e as Error).message??e));}
    finally{setBusy(false);}
  };
  const p=page?.kind==='product'?page.products[0]:undefined;
  const store=page?.sellers[0];
  const listingSource=aliListingSource(page?.pageKey);
  const progress=session?summarizeAli(session):null;
  return <>
    {page===undefined?<p class="muted small">{l('Проверка страницы…','Detecting page…')}</p>:page===null?<p class="muted small">{l('Откройте товар, магазин, категорию или поиск AliExpress.ru','Open an AliExpress.ru product, store, category or search')}</p>:null}
    {p&&<div class="ozon-summary">
      <h3 class="ozon-title">{p.title}</h3>
      <WatchButton product={p} ru={lang==="ru"} tabId={tabId} onRead={value=>{if("skuId" in value)setPage(prev=>prev?{...prev,products:prev.products.map(p=>p.id===value.id&&p.skuId===value.skuId?value:p)}:prev);}}/>
      <CustomsPreview product={p} ru={ru}/>
      {!completeAliProduct(p)&&<p class="muted small">{l('Карточка прочитана частично — можно подгрузить подробности.','Partial product data — load details to complete it.')}</p>}
      <p class="muted small">★ {num(p.rating)} · {l('купили','sold')} {num(p.ordersCount)} · {num(p.reviewCount)} {l('отзывов','reviews')}</p>
      <p class="muted small">{p.deliveries.map(d=>[d.etaText,d.method,d.priceText].filter(Boolean).join(' · ')).join('; ')}</p>
      <details class="ozon-meta"><summary>{l('Подробнее о товаре','Product details')}</summary>
        <p class="muted small">{l('SKU','SKU')}: {p.skuId??'—'} · {l('Старая цена','Original price')}: {rub(p.originalPrice)} · {l('Скидка','Discount')}: {p.discountPercent??'—'}%</p>
        <p class="muted small">{l('Купон','Coupon')}: {rub(p.couponAmount)} {p.couponTerms??''}</p>
        <p class="muted small">{l('Остаток','Stock')}: {num(p.stockCount)} · {p.promotionText??''} {p.promoRemainingText??''}</p>
        <p class="muted small">{p.selectedOptions.map(x=>x.name+': '+x.value).join(' · ')}</p>
        <p class="muted small">{l('Характеристик','Specifications')}: {p.characteristics.length} · {l('Описание','Description')}: {p.description?l('есть','loaded'):l('не загружено','not loaded')}</p>
      </details>
    </div>}
    {store&&<details class="ozon-meta"><summary>{l('Магазин','Store')}: {store.name}</summary>
      <p class="muted small">{[store.official?'Official':null,store.top?l('в топе','Top'):null,store.topDescription].filter(Boolean).join(' · ')}</p>
      <p class="muted small">{l('С','Since')}: {store.joinedAt??store.tenureText??'—'}{store.ageDays!=null?' ('+Math.floor(store.ageDays/365.2425)+' '+l('лет','years')+')':''} · {l('Рейтинг продавца','Seller rating')}: {num(store.sellerRatingPercent)}%</p>
      <p class="muted small">★ {num(store.productRating)} · {l('Заказы','Orders')}: {num(store.deliveredOrders)} · {l('Отзывы','Reviews')}: {num(store.reviewsCount)}</p>
      <p class="muted small">{l('Подписчики','Followers')}: {num(store.subscribers)} · {l('Товаров','Products')}: {num(store.productCount)} · {l('Отправка, дней','Dispatch, days')}: {num(store.averageShippingDays)}</p>
      <button class="link" type="button" onClick={()=>void browser.tabs.create({url:store.url})}>{l('Открыть магазин','Open store')}</button>
    </details>}
    {page&&page.kind!=='product'&&<p class="muted small">{listingSource==='store'?l('Каталог магазина','Store catalog'):listingSource==='category'?l('Категория','Category'):l('Поиск','Search')}{!session?.active?' · '+l('товаров: ','items: ')+page.products.length:''}</p>}
    {p&&<div class="actions">
      <button class="btn primary" disabled={busy} onClick={()=>void current('copy')}>{l('Копировать','Copy')}</button>
      <button class="btn" disabled={busy} onClick={()=>void current('download')}>{l('Скачать','Download')}</button>
      <button class="btn" disabled={busy} onClick={()=>void current('ai')}>{l('Для ИИ','For AI')}</button>
    </div>}
    <button class="btn" disabled={busy} onClick={()=>void current(p?'details':'refresh')}>{p?l('Подгрузить подробности','Load details'):l('Обновить данные','Refresh data')}</button>
    <div class="row"><label for="ali-listing">{l('Собирать карточки из каталогов','Collect catalog product details')}</label>
      <span class="switch"><input id="ali-listing" type="checkbox" role="switch" checked={includeListing} disabled={busy} onChange={e=>{
        const enabled=e.currentTarget.checked;setIncludeListing(enabled);if(session?.active)void command('fas/ali-listing-mode',{includeListing:enabled});
      }}/><i/></span></div>
    {mobile&&<MobileQueue market="AliExpress" mode={collectionMode(true,session?.active?session.mobileMode:mobileMode)} changeMode={mode=>{setMobileMode(mode);if(session?.active)void command('fas/ali-mode',{mobileMode:mode});}} tasks={session?.active?(session.tasks??[]).filter(t=>t.kind==='store'||session.includeListing||t.enrich).map(t=>({...t,title:session.products.find(p=>p.url===t.url)?.title})):[]} tabId={tabId} current={page?.pageKey} paused={session?.paused} ru={ru} busy={busy}/>}
    {session?.active&&progress&&<div class="ozon-meta">
      <p class="muted small num">{l('Карточки прочитаны','Product pages read')}: <strong>{progress.productsRead}/{progress.discovered}</strong> · {l('Магазины прочитаны','Stores read')}: {progress.storesRead}</p>
      <p class="muted small num">{l('Полные','Complete')}: {progress.productsComplete??0} · {l('Неполные','Partial')}: {progress.productsPartial??0}</p>
      <progress style={{width:'100%'}} value={progress.productsRead} max={Math.max(1,progress.discovered)} />
      <p class="muted small num">{l('Ожидают','Pending')}: {progress.pending} · {l('Ошибки','Failed')}: {progress.failed} · {session.paused?l('Пауза','Paused'):progress.phase==='collecting'?l('Сбор','Collecting'):progress.pending?l('Ожидание','Waiting'):l('Готово','Ready')}</p>
      {session.renderedProducts&&collectionMode(mobile,session.mobileMode)==='auto'&&<p class="muted small">{l('Карточки загружаются в фоновой вкладке','Loading cards in a background tab')}</p>}
      {progress.lastError&&<p class="muted small" role="status">{progress.lastError==='ANDROID_FOREGROUND_REQUIRED'?l('Firefox не загрузил фоновую вкладку. Очередь сохранена — откройте следующую карточку.','Firefox could not load an inactive tab. Queue retained; open the next item.'):progress.lastError}</p>}
      {!!progress.failed&&<details><summary>{l('Карточки с ошибками','Failed items')} ({progress.failed})</summary>{(session.tasks??[]).filter(t=>t.state==='failed').slice(0,12).map(t=><p key={t.url} class="muted small"><a href={t.url} target="_blank" rel="noreferrer">{t.url.split('/').at(-1)?.split('?')[0]}</a> · {t.error}</p>)}</details>}
      <div class="actions">
        {session.paused||progress.failed>0&&!progress.pending?<button class="btn" disabled={busy} onClick={()=>void command('fas/ali-resume')}>{l('Продолжить / повторить','Resume / retry')}</button>:progress.pending>0?<button class="btn" disabled={busy} onClick={()=>void command('fas/ali-pause')}>{l('Пауза','Pause')}</button>:null}
        <button class="link" onClick={()=>void browser.runtime.openOptionsPage()}>{l('Настройки сбора','Collection settings')}</button>
      </div>
    </div>}
    {session?.active?<><p class="muted small num">{l('Запись активна','Recording')} · {l('Товары','Products')}: <strong>{session.products.length}</strong> · {l('Магазины','Stores')}: {session.sellers.length}</p>
      <div class="actions"><button class="btn primary" disabled={busy} onClick={()=>{const stop=()=>void command('fas/ali-stop');if(progress&&(progress.pending||progress.failed||progress.productsPartial))ask(l('Не все карточки обработаны. Скачать неполный результат?','Some cards are unfinished. Export partial results?'),stop,l('Остановить','Stop'),false);else stop();}}>{l('Стоп и скачать','Stop & download')}</button><button class="btn" disabled={busy} onClick={()=>void current('refresh')}>{l('Обновить','Refresh')}</button></div>
    </>:<button class="btn primary" disabled={busy} onClick={()=>void start()}>{l('Начать запись','Start recording')}</button>}
    {session&&!session.active&&session.tasks?.some(t=>t.state!=='done')&&<button class="btn" disabled={busy} onClick={()=>void browser.permissions.request({origins:ALI_ORIGINS}).then(granted=>{if(granted)void command('fas/ali-resume');},()=>setStatus(l('Нет доступа к AliExpress','AliExpress access denied')))}>{l('Продолжить сохранённую запись','Continue saved recording')}</button>}
    {session&&!session.paused&&!!progress?.productsPartial&&!progress.pending&&<button class="btn" disabled={busy} onClick={()=>void browser.permissions.request({origins:ALI_ORIGINS}).then(granted=>{if(granted)void command('fas/ali-retry-partial');},()=>setStatus(l('Нет доступа к AliExpress','AliExpress access denied')))}>{l('Дочитать неполные карточки','Complete partial cards')} ({progress.productsPartial})</button>}
    {session&&(session.products.length>0||session.sellers.length>0)&&<button class="btn" disabled={busy} onClick={()=>download(session)}>{l('Скачать собранное','Export collected')}</button>}
    {session&&!session.active&&(session.products.length>0||session.sellers.length>0)&&<button class="link" disabled={busy} onClick={()=>ask(l('Удалить собранные товары, магазины и очередь?','Delete collected products, stores and queue?'),()=>void command('fas/ali-clear'))}>{l('Очистить запись','Clear recording')}</button>}
    {prepared!==null&&<button class="btn" onClick={()=>void copyTextToClipboard(prepared).then(()=>{setPrepared(null);setStatus(l('Скопировано','Copied'));},e=>setStatus(String(e)))}>{l('Копировать готовый текст','Copy prepared text')}</button>}
    {status&&<p class="muted small" role="status">{status}</p>}
  </>;
}
