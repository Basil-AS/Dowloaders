import {CommerceCardActions} from '../../ui/CommerceCardActions';
import {summarizeOzonSources} from '../../core/ozon-session-model';
import { exportMarket } from '../../core/market-export';
import {describeOzon} from '../../core/ozon-export';
import {useMarketDownload} from '../../ui/use-market-download';
import { MobileQueue } from './MobileQueue';
import { androidRuntime } from '../../core/platform-runtime';
import { collectionMode,type QueueMode } from '../../core/mobile-queue';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { WatchButton } from '../../ui/WatchButton';
import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { OZON_ORIGINS, formatOzonProductsFile, missingFields, type OzonProductFormat, type OzonProduct, type OzonSeller } from '../../core/ozon';
import { getOzonSession, type OzonSession } from '../../core/ozon-session';
import { OzonBackgroundUnavailable, sendOzonControl } from '../../core/ozon-background';
import { ozonListingType, type OzonListingType } from '../../core/ozon-listing';
import { readPageContext,readOzonSellerTab, readOzonTab, revealOzonDetails } from '../../core/pipeline';
import { deliveryLabel } from '../../core/export-delivery';
import { copyTextToClipboard } from '../../core/clipboard';
import { formatCompactProduct, formatCompactProductForAi } from '../../core/compact-product';
import { isFirefoxAndroid } from '../../core/platform';
import { loadSettings, watchSettings } from '../../core/settings';
import { CustomsPreview } from '../../ui/CustomsPreview';
import { Radios } from '../../ui/Radios';
import { productPricing } from '../../core/customs';
import { pricingText } from '../../core/price-total';
import {IconPause,IconPlay,IconStop} from '../../ui/icons';
import type { Lang } from '../../core/types';

interface Props {
  tabId: number | null | undefined;
  lang: Lang;
  format: OzonProductFormat;
  onFormat: (f: OzonProductFormat) => void;
}
export function OzonPanel({ tabId, lang, format, onFormat }: Props) {
  const ru = lang === 'ru';
  const ask=useConfirmDialog();
  const l = (r: string, e: string) => ru ? r : e;
  const [session, setSession] = useState<OzonSession | null>(null);
  const [product, setProduct] = useState<OzonProduct | null | undefined>(undefined);
  const [working, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const {exporting,downloadRecording}=useMarketDownload('ozon',format==='json'?'json':'md',ru,setStatus);
  const busy=working||exporting;
  const [storageError,setStorageError]=useState(false);
  const [backgroundUnavailable, setBackgroundUnavailable] = useState(false);
  const [retryCopy, setRetryCopy] = useState<string | null>(null);
  const [mobile,setMobile]=useState(isFirefoxAndroid(navigator.userAgent)),[mobileMode,setMobileMode]=useState<QueueMode>('guided');
  useEffect(()=>{void androidRuntime().then(m=>{setMobile(m);if(m)setWantListing(true);});},[]);
  const [listingPage, setListingPage] = useState<OzonListingType | null>(null);
  const [wantListing, setWantListing] = useState(false);
  const [queueLimit, setQueueLimit] = useState(10000);
  const [pacing,setPacing]=useState({workers:4,interval:1800});
  const [sellerProfile, setSellerProfile] = useState<OzonSeller | null>(null);
  useEffect(() => {
    let alive = true;
    const apply=(s:Awaited<ReturnType<typeof loadSettings>>)=>{if(alive){setQueueLimit(s.ozon.queueLimit);setPacing({workers:s.ozon.listingConcurrency??4,interval:s.ozon.requestIntervalMs});}};
    void loadSettings().then(apply).catch(() => {});
    const stop = watchSettings(apply);
    return () => { alive = false; stop(); };
  }, []);
  useEffect(() => {
    let alive = true;
    let revision=0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read=async()=>{
      const current=++revision;
      const value=await getOzonSession().catch(()=>undefined);
      if(!alive||current!==revision)return;
      setStorageError(value===undefined);
      if(value===undefined)return;
      setSession(value);
      if(value?.active)setWantListing(!!value.listingEnabled);
    };
    void read().catch(()=>{});
    const changed = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area!=='local'||!changes.ozonStateV4||timer)return;
      timer=setTimeout(()=>{timer=null;void read().catch(()=>{});},mobile?400:80);
    };
    browser.storage.onChanged.addListener(changed);
    return () => { alive = false; if (timer) clearTimeout(timer); browser.storage.onChanged.removeListener(changed); };
  }, [mobile]);
  useEffect(() => {
    setProduct(undefined);
    setSellerProfile(null);
    if (typeof tabId !== 'number') return;
    let alive = true;
    void browser.tabs.get(tabId).then(async t => {
      if(!alive)return;
      const type=t.url?ozonListingType(t.url):(await readPageContext(tabId)).ozonListing??null;
      if(!alive)return;
      if(type){const current=await getOzonSession().catch(()=>null);if(!alive)return;if(!current?.active)setWantListing(true);}
      setListingPage(type);
      if (type) {
        setProduct(null);
        if (type === 'seller') void readOzonSellerTab(tabId).then(seller => { if (alive) setSellerProfile(seller); }, () => {});
        return;
      }
      void readOzonTab(tabId).then(p => { if (alive) setProduct(p); }, () => { if (alive) setProduct(null); });
    }).catch(()=>{if(alive)setProduct(null);});
    return () => { alive = false; };
  }, [tabId]);

  const sourceGroups=session?summarizeOzonSources(session.products,session.listingQueue??[],session.mobileCandidates??[]):[];
  const sourceLabel=(value:string)=>{try{const u=new URL(value);return (u.searchParams.get('text')??decodeURIComponent(u.pathname)).slice(0,120);}catch{return value.slice(0,120);}};
  const money = (v: number | null) => v === null ? '—' : v.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US') + (product?.currency === 'RUB' ? ' ₽' : product?.currency ? ' ' + product.currency : '');
  const priceDetails=product?pricingText(productPricing(product,null),ru):null;
  const activeQueueCount=session?.listingStats?.queued??0;
  const exportSession = (s:OzonSession) => downloadRecording(s.id);
  const run = async (type: 'fas/ozon-start' | 'fas/ozon-stop' | 'fas/ozon-add' | 'fas/ozon-clear' | 'fas/ozon-queue-clear' | 'fas/ozon-listing-mode' | 'fas/ozon-listing-rescan' | 'fas/ozon-listing-enrich' | 'fas/ozon-mode' | 'fas/ozon-resume' | 'fas/ozon-pause', replace = false, enabled = wantListing,mode=mobileMode) => {
    setBusy(true); setStatus(''); setBackgroundUnavailable(false);
    try {
      const r = await sendOzonControl(
        { sendMessage: msg => browser.runtime.sendMessage(msg) },
        { type, ...((type === 'fas/ozon-queue-clear' || type === 'fas/ozon-listing-mode' || type === 'fas/ozon-stop') && {sessionId: session?.id}), tabId: typeof tabId === 'number' ? tabId : undefined, replace, enabled,mobileMode:mode },
      ) as { session?: OzonSession | null; error?: string };
      if (r.error) throw new Error(r.error);
      const next = r.session ?? null;
      setSession(next);
      if (next?.active) setWantListing(!!next.listingEnabled);
      if (type === 'fas/ozon-stop' && next) await exportSession(next);
    } catch (e) {
      // The command might have succeeded before Firefox lost the reply.
      // Re-read local state; never automatically run start/stop twice.
      if (e instanceof OzonBackgroundUnavailable) {
        setBackgroundUnavailable(true);
        const latest = await getOzonSession().catch(() => null);
        setSession(latest);
        if (latest?.active) setWantListing(!!latest.listingEnabled);
        setStatus(latest?.active && type === 'fas/ozon-start'
          ? l('Запись активна. Переподключение к обработчику не удалось; попробуйте открыть расширение снова.',
              'Recording is active. The background connection was lost; reopen the extension.')
          : l('Фоновый обработчик расширения недоступен. Перезапустите расширение и откройте страницу Ozon снова.',
              'Extension background is unavailable. Restart the extension and reopen the Ozon page.'));
      } else {
        if (type === 'fas/ozon-listing-mode') setWantListing(!!session?.listingEnabled);
        setStatus((e as Error).message==='RECORDING_CHANGED'?l('Запись изменилась. Откройте панель заново.','Recording changed. Reopen this panel.'):(e as Error).message==='MARKETPLACE_COOLDOWN'?l('Площадка ограничила запросы. Продолжение доступно после паузы.','The marketplace restricted requests. Resume after the cooldown.'):((e as Error).message ?? String(e)));
      }
    } finally { setBusy(false); }
  };
  const begin = async (replace:boolean) => {
    try {
      // Request only Ozon access, from the direct user gesture.
      if (!(await browser.permissions.request({ origins: OZON_ORIGINS }))) { setStatus(l('Нет разрешения на Ozon', 'Ozon permission denied')); return; }
      await run('fas/ozon-start', replace, wantListing);
    } catch (e) { setStatus((e as Error).message); }
  };
  const start=()=>{
    const replace=!!session?.products.length||!!session?.sellers?.length||!!session?.mobileCandidates?.length||!!session?.listingQueue?.length;
    if(replace)ask(l('Предыдущая запись будет удалена. Начать новую?','The previous recording will be deleted. Start a new one?'),()=>void begin(true),l('Заменить','Replace'));
    else void begin(false);
  };
  const current = async (action: 'copy' | 'ai' | 'download' | 'details') => {
    if (typeof tabId !== 'number') return;
    setBusy(true); setStatus(''); setRetryCopy(null);
    try {
      if (action === 'details') {
        if (!(await revealOzonDetails(tabId))) throw new Error(l('Блок подробностей не найден', 'Details section not found'));
        await new Promise(r => setTimeout(r, 1600));
      }
      const p = (action==='copy'||action==='ai')&&product?product:await readOzonTab(tabId,undefined,true);
      setProduct(p);
      if (!p) throw new Error(l('Карточка товара не распознана', 'Product not detected'));
      if (action === 'details') {
        if (session?.active) await run('fas/ozon-add');
        setStatus(l('Подробности перечитаны. При необходимости прокрутите страницу ниже.', 'Details re-read. Scroll further on the page if needed.'));
      } else if (action === 'copy'||action==='ai') {
        const value = (action==='ai'?formatCompactProductForAi:formatCompactProduct)(p,{ru,provider:'ozon'});
        try {
          await copyTextToClipboard(value);
          setStatus(l('Скопировано', 'Copied'));
        } catch {
          setRetryCopy(value);
          setStatus(l('Текст готов. Нажмите «Копировать» снова.', 'Text ready. Tap Copy again.'));
        }
      } else {
        setStatus(deliveryLabel(await exportMarket('Ozon',{products:[p]},format,ru,describeOzon,rate=>formatOzonProductsFile([p],format,[],rate)),lang==='ru'));
      }
    } catch (e) { setStatus((e as Error).message); }
    finally { setBusy(false); }
  };
  const collectionSettings = (
    <details class="ozon-collection-settings">
    <summary>{l('Настройки сбора', 'Collection settings')}</summary>
    <div class="row">
      <label for="ozon-collect-listings">{l('Собирать из выдачи', 'Collect listing results')}</label>
      <span class="switch"><input id="ozon-collect-listings" type="checkbox" role="switch" checked={wantListing}
        disabled={busy} onChange={e => {
          const enabled = e.currentTarget.checked;
          setWantListing(enabled);
          if (session?.active) void run('fas/ozon-listing-mode', false, enabled);
        }}/><i /></span>
    </div>
    {session?.active&&session.recordingScope==='cards'&&session.listingEnabled&&<p class="muted small">{l('Записываются открытые карточки и подключённые выдачи.','Open cards and attached listings are being recorded.')}</p>}
    {!!(session?.listingQueue?.length || session?.mobileCandidates?.length) &&
      <button class="link small" type="button" disabled={busy} onClick={() => ask(
        l('Отключить сбор из выдачи и удалить незавершённые задания? Сохранённые товары и магазины останутся.',
          'Turn off listing capture and remove unfinished tasks? Saved products and stores will be kept.'),
        () => void run('fas/ozon-queue-clear'), l('Очистить', 'Clear'))}>
        {l('Очистить очередь', 'Clear queue')}
      </button>}
    {session?.active&&session.recordingScope==='listing'&&<p class="muted small">{l('Только подключённые выдачи; выключение сканера не добавляет открытые карточки.','Attached listings only; disabling scanning does not add open cards.')}</p>}
    <p class="muted small"><button class="link" type="button" onClick={() => void browser.runtime.openOptionsPage()}>{l('Настроить очередь и скорость', 'Configure queue and pacing')}</button></p>
    {mobile&&<MobileQueue market="Ozon" mode={collectionMode(true,session?.active?session.mobileMode:mobileMode)} changeMode={mode=>{setMobileMode(mode);if(session?.active)void run('fas/ozon-mode',false,wantListing,mode);}} tasks={session?.active&&session.listingEnabled?(session.mobileCandidates??[]).map(t=>({...t,kind:'product' as const})):[]} tabId={tabId} current={product?.url} ru={ru} busy={busy}/>}
    </details>
  );
  return <>
    {product === undefined ? <p class="muted small">{l('Проверка карточки…', 'Detecting product…')}</p> : product === null ? (
      listingPage ? <p class="muted small">{l('Выдача Ozon', 'Ozon listing')} · {listingPage === 'search' ? l('поиск', 'search') : listingPage === 'category' ? l('категория', 'category') : l('продавец', 'seller')}</p> :
      <p class="muted small">{l('Откройте карточку товара', 'Open a product page')}</p>
    ) : <>
      <div class="ozon-summary">
        <CustomsPreview product={product} ru={ru} compact/>
      </div>
      {!listingPage&&<div class="ozon-format-row">
        <span id="ozon-format-label">{l('Формат','Format')}</span>
        <Radios<OzonProductFormat> name="ozon-output-format" labelledBy="ozon-format-label" value={format} onChange={onFormat}
          options={[["md","MD"],["txt","TXT"],["json","JSON"]]}/>
      </div>}
      <CommerceCardActions ru={ru} busy={busy} layout="compact" primaryLabel={l('Сохранить товар','Save product')}
        download={()=>void current('download')} copy={()=>void current('copy')} ai={()=>void current('ai')}/>
      {!session?.active && <details class="ozon-advanced-details">
      <summary>{l('Дополнительно', 'More options')}</summary>
      <details class="ozon-meta ozon-product-details">
        <summary>{l('Данные товара', 'Product details')}</summary>
        <h3 class="ozon-title">{product.title}</h3>
        <WatchButton product={product} ru={ru} tabId={tabId} onRead={p=>{if('cardPrice' in p)setProduct(p);}}/>
        <p class="muted small num">#{product.sku}</p>
        {!!product.categoryPath?.length&&<p class="muted small">{product.categoryPath.join(' › ')}</p>}
        {priceDetails&&<p class="muted small">{priceDetails.label} · {priceDetails.payment} · {priceDetails.duty}</p>}
        <p class="muted small">{product.cardPriceLabel ?? l('Льготная цена', 'Discounted price')}: {money(product.cardPrice)} · {l('Обычная', 'Regular')}: {money(product.price)}</p>
        <p class="muted small">★ {product.rating ?? '—'} · {product.reviewCount ?? '—'} {l('отзывов', 'reviews')} · {product.seller?.name ?? '—'}</p>
        <p class="muted small">{l('Магазин', 'Seller')}: {product.seller?.name ?? '—'}{product.seller?.premium === true ? ' · Premium' : ''}</p>
        <p class="muted small">{l('Заказов магазина', 'Seller orders')}: {product.seller?.orders ?? '—'} · {l('Работает с Ozon', 'On Ozon')}: {product.seller?.tenure ?? '—'} · {l('Отзывов о магазине', 'Seller reviews')}: {product.seller?.reviewCountText ?? '—'}</p>
        <p class="muted small">{l('Средний рейтинг товаров продавца', 'Seller product average')}: {product.seller?.productAverageRating ?? '—'} · {l('Купили товар', 'Product purchases')}: {product.purchasesCount ?? '—'}</p>
        <p class="muted small">{l('Доставка', 'Delivery')}: {product.deliveries?.length ? product.deliveries.map(d => [d.method,d.etaText,d.costText].filter(Boolean).join(' · ')).join('; ') : '—'}</p>
        <p class="muted small">{l('Международная доставка', 'International shipping')}: {product.globalDelivery === true ? l('да', 'yes') : l('не установлено', 'unknown')}</p>
        <p class="muted small">{l('Характеристик', 'Specifications')}: {product.characteristics.length} · {l('Нет данных', 'Missing')}: {missingFields(product).length}</p>
        <button class="btn" disabled={busy} onClick={() => void current('details')}>{l('Подгрузить подробности', 'Load details')}</button>
      </details>
      {collectionSettings}
      </details>}
    </>}
    {(product === undefined || product === null) && collectionSettings}
    {sellerProfile && <details class="ozon-meta">
      <summary>{l('Данные магазина', 'Store details')}: {sellerProfile.name}</summary>
      <p class="muted small">Premium: {sellerProfile.premium ? l('да', 'yes') : '—'} · ★ {sellerProfile.rating ?? '—'}</p>
      <p class="muted small">{l('Заказов', 'Orders')}: {sellerProfile.orders ?? '—'} · {l('Отзывы магазина', 'Store reviews')}: {sellerProfile.reviewCountText ?? '—'}</p>
      <p class="muted small">{l('Работает с Ozon', 'On Ozon')}: {sellerProfile.tenure ?? '—'} · {l('Средний рейтинг товаров', 'Product average rating')}: {sellerProfile.productAverageRating ?? '—'}</p>
      {sellerProfile.verifiedBrands && <p class="muted small">{l('Проверенные бренды магазина', 'Store verified brands')}: {sellerProfile.verifiedBrands.length ? sellerProfile.verifiedBrands.join(', ') : '—'}</p>}
    </details>}
    {listingPage === 'seller' && session?.active && <button class="btn" type="button" disabled={busy}
      onClick={() => {
        if (typeof tabId !== 'number') return;
        void readOzonSellerTab(tabId).then(s => { setSellerProfile(s); return run('fas/ozon-add'); },
          e => setStatus(String((e as Error).message ?? e)));
      }}>
      {l('Обновить данные магазина', 'Refresh store details')}
    </button>}

    {!!session?.active && <div class="ozon-recording-strip" role="status" aria-live="polite">
      <span class={`ozon-recording-indicator${session.paused?' is-paused':''}`} aria-hidden="true"/>
      <span class="ozon-recording-copy"><strong>{session.paused?l('Сбор приостановлен','Collection paused'):l('Запись коллекции','Collection recording')}</strong>
        <span>{session.products.length} {l('товара','products')} · {activeQueueCount} {l('в очереди','queued')}</span></span>
      <button class="icon-btn" type="button" aria-label={session.paused?l('Продолжить запись','Resume collection'):l('Пауза записи','Pause collection')} disabled={busy}
        onClick={()=>void run(session.paused?'fas/ozon-resume':'fas/ozon-pause')}>
        {session.paused?<IconPlay/>:<IconPause/>}
      </button>
      <button class="icon-btn" type="button" aria-label={l('Стоп и скачать','Stop & download')} disabled={busy} onClick={()=>void run('fas/ozon-stop')}><IconStop/></button>
    </div>}
    {!!session?.active && (!product || !!listingPage) && <details class="ozon-session-details" open={!!listingPage}>
      <summary>{l('Подробнее о записи','Recording details')}</summary>
      {!!product&&!session.paused&&<button class="btn" disabled={busy} onClick={() => void run('fas/ozon-add')}>{l('Обновить товар', 'Refresh product')}</button>}
      <div class="ozon-summary" role="status" aria-live="polite">
      {(!!session.products.length || !!session.sellers?.length) && <button class="btn" disabled={busy} onClick={() => void exportSession(session)}>{l('Скачать собранное', 'Export collected')}</button>}
      <p class="small"><strong>{session.paused?l('Сбор приостановлен','Collection paused'):!session.listingEnabled
        ? l('Запись активна · сбор выдачи выключен', 'Recording · listing collection off')
        : session.listingStats?.phase === 'collecting' ? l('● Собираем товары', '● Collecting products')
        : session.listingStats?.phase === 'waiting' && session.listingStats?.foundResults === false ? l('Выдача не найдена в разметке страницы', 'Listing widget not found on page')
        : session.listingStats?.phase === 'scanning' ? l('◌ Ищем товары на странице', '◌ Scanning current listing')
        : (session.listingStats?.queued ?? 0) > 0 ? l('Очередь · ожидание вкладки', 'Queued · waiting for source tab')
        : l('Очередь пуста. Прокрутите выдачу.', 'Queue empty. Scroll for more.')}</strong></p>
      <div class="market-stats small num">
        <span>{l('Сохранено','Saved')} <b>{session.products.length}</b></span>
        <span>{l('В очереди','Queued')} <b>{session.listingStats?.queued ?? 0}</b></span>
        <span class={session.listingStats?.failed?'warn':''}>{l('Ошибки','Errors')} <b>{session.listingStats?.failed ?? 0}</b></span>
      </div>
      <details class="ozon-meta small"><summary>{l('Статистика','Statistics')}</summary>
        <p>{l('Магазинов','Stores')}: {session.sellers?.length ?? 0} · {l('Обнаружено','Discovered')}: {session.listingStats?.discovered ?? 0} · {l('Запросы','Requests')}: {session.listingStats?.attempted ?? 0} · {l('Лимит','Limit')}: {queueLimit}</p>
      </details>
      {!!sourceGroups.length&&<details class="ozon-meta small"><summary>{l('Очередь по выдачам','Queue by listing')} ({sourceGroups.length})</summary>
        {sourceGroups.slice(0,20).map(g=><p key={g.url}>{sourceLabel(g.url)} · {l('сохранено','saved')} {g.saved} · {l('в очереди','pending')} {g.pending}</p>)}
        {sourceGroups.length>20&&<p class="muted">{l('Ещё','More')}: {sourceGroups.length-20}</p>}
        <p class="muted">{l('До','Up to')} {mobile?1:pacing.workers} {l('одновременных чтений, интервал запуска','concurrent reads, start interval')} {pacing.interval} {l('мс','ms')}</p>
      </details>}
      {session.listingStats?.admissionLimited&&<p class="warn small">{l('Лимит очереди достигнут. Оставьте выдачу открытой до приёма остальных товаров или увеличьте лимит.','Queue capacity reached. Keep the listing open until the remaining products are accepted, or increase the limit.')}</p>}
      {session.listingEnabled&&<p class="muted small">{l('Новые страницы в подключённой вкладке дополняют очередь.','New catalogs in the attached tab append to the existing queue.')}</p>}
      {session.products.some(p=>p.detailsStatus==='deferred')&&<p class="muted small">{l('Неполные карточки','Deferred cards')}: <b>{session.products.filter(p=>p.detailsStatus==='deferred').length}</b> · {l('основной сбор без вкладок','primary capture without helper tabs')}</p>}
      {!!listingPage && !!session.listingEnabled && !session.paused && <div class="actions">
        <button class="link small" type="button" disabled={busy} onClick={() => void run('fas/ozon-listing-rescan')}>
          {session.listingSourceTabIds!==undefined&&typeof tabId==='number'&&!session.listingSourceTabIds.includes(tabId)?l('Добавить эту выдачу в очередь','Append this listing'):l('Повторно проверить страницу', 'Scan page again')}
        </button>
        {!mobile&&!(session.listingQueue?.length)&&session.products.some(p=>p.detailsStatus==='deferred')&&<button class="link small" disabled={busy} onClick={()=>ask(l('Дочитать неполные карточки во вспомогательных вкладках?','Complete deferred cards using helper tabs?'),()=>void run('fas/ozon-listing-enrich'))}>{l('Дочитать неполные карточки','Complete deferred cards')}</button>}
      </div>}
      {!!listingPage && !!session.listingEnabled && (session.listingStats?.discovered ?? 0) === 0 &&
        <p class="muted small">{l('Если счётчик равен нулю, прокрутите страницу с товарами. Проверьте разрешение доступа к Ozon.', 'If zero, scroll the product listing and check Ozon access permission.')}</p>}
      </div>
    </details>}
    {!session?.active && <div class="market-downloads">
    {!session?.active&&<button class="btn primary" disabled={busy} onClick={() => void start()}>{l('Начать запись', 'Start recording')}</button>}
    {!session?.active&&!!(session?.mobileCandidates?.length||session?.listingQueue?.length)&&<button class="btn" disabled={busy} onClick={()=>void run('fas/ozon-resume')}>{l('Продолжить очередь','Resume queue')}</button>}
    {!session?.active && (!!session?.products.length || !!session?.sellers?.length) && <button class="btn" disabled={busy} onClick={() => void exportSession(session)}>{l('Скачать собранное', 'Export collected')}</button>}
    </div>}
    {!session?.active && (!!session?.products.length || !!session?.sellers?.length || !!session?.listingQueue?.length || !!session?.mobileCandidates?.length) && <button class="link" disabled={busy} onClick={()=>ask(l('Удалить собранные товары, магазины и очередь?','Delete collected products, stores and queue?'),()=>void run('fas/ozon-clear'))}>{l('Очистить запись', 'Clear recording')}</button>}
    {retryCopy !== null && <button class="btn primary" type="button" onClick={()=>{
      void copyTextToClipboard(retryCopy).then(()=>{
        setRetryCopy(null);setStatus(l('Скопировано','Copied'));
      },e=>setStatus(String((e as Error).message ?? e)));
    }}>{l('Копировать готовый текст','Copy prepared text')}</button>}
    {session?.active && session.lastError && <p class="warn small">{session.lastError==='MARKETPLACE_COOLDOWN'?l('Ограничение площадки · очередь сохранена','Marketplace cooldown · queue retained'):session.lastError==='ANDROID_FOREGROUND_REQUIRED'?l('Очередь сохранена. Открывайте карточки в браузере.','Queue retained. Open cards in the browser.'):session.lastError}</p>}
    {storageError && <p class="err small" role="alert">{l('Не удалось прочитать запись Ozon. Проверьте свободное место и доступ к хранилищу. Повторно откройте панель.', 'Could not load the Ozon recording. Check storage access and available space, then reopen the panel.')}</p>}
    {status && <p class="muted small" role="status" aria-live="polite">{status}</p>}
    {backgroundUnavailable && <button class="btn" type="button" disabled={busy}
      onClick={() => browser.runtime.reload()}>
      {l('Перезапустить расширение', 'Restart extension')}
    </button>}
  </>;
}
