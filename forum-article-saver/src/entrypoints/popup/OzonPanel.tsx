import { WatchButton } from '../../ui/WatchButton';
import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { OZON_ORIGINS, formatOzonProducts, missingFields, type OzonFormat, type OzonProduct, type OzonSeller } from '../../core/ozon';
import { getOzonSession, type OzonSession } from '../../core/ozon-session';
import { OzonBackgroundUnavailable, sendOzonControl } from '../../core/ozon-background';
import { ozonListingType, type OzonListingType } from '../../core/ozon-listing';
import { readOzonSellerTab, readOzonTab, revealOzonDetails } from '../../core/pipeline';
import { saveBlob } from '../../core/run';
import { copyTextToClipboard } from '../../core/clipboard';
import { isFirefoxAndroid } from '../../core/platform';
import { loadSettings, watchSettings } from '../../core/settings';
import { estimateRuCustomsPayment, RU_CUSTOMS_RULES } from '../../core/ozon-customs';
import type { Lang } from '../../core/types';

interface Props {
  tabId: number | null | undefined;
  lang: Lang;
  format: OzonFormat;
  onFormat: (f: OzonFormat) => void;
}
export function OzonPanel({ tabId, lang, format, onFormat }: Props) {
  const ru = lang === 'ru';
  const l = (r: string, e: string) => ru ? r : e;
  const [session, setSession] = useState<OzonSession | null>(null);
  const [product, setProduct] = useState<OzonProduct | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [backgroundUnavailable, setBackgroundUnavailable] = useState(false);
  const [retryCopy, setRetryCopy] = useState<string | null>(null);
  const mobile = isFirefoxAndroid(navigator.userAgent);
  const [listingPage, setListingPage] = useState<OzonListingType | null>(null);
  const [wantListing, setWantListing] = useState(false);
  const [queueLimit, setQueueLimit] = useState(192);
  const [sellerProfile, setSellerProfile] = useState<OzonSeller | null>(null);
  const [customsRate, setCustomsRate] = useState('');
  const [customsParcelWeight, setCustomsParcelWeight] = useState('');
  const [customsDeclaredRub, setCustomsDeclaredRub] = useState('');
  useEffect(() => {
    let alive = true;
    void loadSettings().then(s => { if (alive) setQueueLimit(s.ozon.queueLimit); }).catch(() => {});
    const stop = watchSettings(s => { if (alive) setQueueLimit(s.ozon.queueLimit); });
    return () => { alive = false; stop(); };
  }, []);
  useEffect(() => {
    let alive = true;
    void getOzonSession().then(s => {
      if (alive) { setSession(s); if (s?.active) setWantListing(!!s.listingEnabled); }
    }, () => {});
    let queued: OzonSession | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const apply = (value: OzonSession | null) => {
      if (!alive) return;
      setSession(value);
      if (value?.active) setWantListing(!!value.listingEnabled);
    };
    const changed = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area !== 'local' || !changes.ozonSession) return;
      const updated = (changes.ozonSession.newValue as OzonSession | undefined) ?? null;
      if (!mobile) { apply(updated); return; }
      // Large Ozon sessions may change repeatedly while the mobile popup is
      // visible. Coalesce UI renders; the recording and badge remain in sync.
      queued = updated;
      if (timer) return;
      timer = setTimeout(() => { timer = null; apply(queued); }, 400);
    };
    browser.storage.onChanged.addListener(changed);
    return () => { alive = false; if (timer) clearTimeout(timer); browser.storage.onChanged.removeListener(changed); };
  }, [mobile]);
  useEffect(() => {
    setProduct(undefined);
    setSellerProfile(null);
    if (typeof tabId !== 'number') return;
    let alive = true;
    void browser.tabs.get(tabId).then(t => {
      if (!alive) return;
      const type = ozonListingType(t.url);
      setListingPage(type);
      if (type) {
        setProduct(null);
        if (type === 'seller') void readOzonSellerTab(tabId).then(seller => { if (alive) setSellerProfile(seller); }, () => {});
        return;
      }
      void readOzonTab(tabId).then(p => { if (alive) setProduct(p); }, () => { if (alive) setProduct(null); });
    }, () => { if (alive) setProduct(null); });
    return () => { alive = false; };
  }, [tabId]);

  const money = (v: number | null) => v === null ? '—' : v.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US') + (product?.currency === 'RUB' ? ' ₽' : product?.currency ? ' ' + product.currency : '');
  const rub = (v: number) => v.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US') + ' ₽';
  const customsPrice = customsDeclaredRub.trim() || (product?.currency === 'RUB' && product.price != null ? String(product.price) : '');
  const customsCalc = product && customsRate.trim() && customsPrice.trim()
    ? estimateRuCustomsPayment(Number(customsPrice), Number(customsRate),
        customsParcelWeight.trim() ? Number(customsParcelWeight) : null)
    : null;
  const exportSession = (s: OzonSession) => {
    if (!s.products.length && !(s.sellers?.length)) { setStatus(l('Нет собранных данных', 'No recorded data')); return; }
    const stamp = s.startedAt.replace(/[:.]/g, '-').slice(0, 19);
    const manual = saveBlob(formatOzonProducts(s.products, format, s.sellers), 'ozon-products-' + stamp + '.' + format, format);
    setStatus(manual ? l('Файл готов. Нажмите «Скачать» ниже.', 'File ready. Tap Download below.')
      : l('Экспорт запущен; запись сохранена локально', 'Export started; recording retained locally'));
  };
  const run = async (type: 'fas/ozon-start' | 'fas/ozon-stop' | 'fas/ozon-add' | 'fas/ozon-clear' | 'fas/ozon-listing-mode' | 'fas/ozon-listing-rescan', replace = false, enabled = wantListing) => {
    setBusy(true); setStatus(''); setBackgroundUnavailable(false);
    try {
      const r = await sendOzonControl(
        { sendMessage: msg => browser.runtime.sendMessage(msg) },
        { type, tabId: typeof tabId === 'number' ? tabId : undefined, replace, enabled },
      ) as { session?: OzonSession | null; error?: string };
      if (r.error) throw new Error(r.error);
      const next = r.session ?? null;
      setSession(next);
      if (type === 'fas/ozon-stop' && next) exportSession(next);
    } catch (e) {
      // The command might have succeeded before Firefox lost the reply.
      // Re-read local state; never automatically run start/stop twice.
      if (e instanceof OzonBackgroundUnavailable) {
        setBackgroundUnavailable(true);
        const latest = await getOzonSession().catch(() => null);
        setSession(latest);
        setStatus(latest?.active && type === 'fas/ozon-start'
          ? l('Запись активна. Переподключение к обработчику не удалось; попробуйте открыть расширение снова.',
              'Recording is active. The background connection was lost; reopen the extension.')
          : l('Фоновый обработчик расширения недоступен. Перезапустите расширение и откройте страницу Ozon снова.',
              'Extension background is unavailable. Restart the extension and reopen the Ozon page.'));
      } else {
        setStatus((e as Error).message ?? String(e));
      }
    } finally { setBusy(false); }
  };
  const start = async () => {
    const replace = !!session?.products.length || !!session?.sellers?.length;
    if (replace && !window.confirm(l('Начать новую запись и заменить предыдущую? Сначала экспортируйте её при необходимости.', 'Start a new recording and replace the previous one? Export it first if needed.'))) return;
    try {
      // Request only Ozon access, from the direct user gesture.
      if (!(await browser.permissions.request({ origins: OZON_ORIGINS }))) { setStatus(l('Нет разрешения на Ozon', 'Ozon permission denied')); return; }
      await run('fas/ozon-start', replace, wantListing);
    } catch (e) { setStatus((e as Error).message); }
  };
  const current = async (action: 'copy' | 'download' | 'details') => {
    if (typeof tabId !== 'number') return;
    setBusy(true); setStatus(''); setRetryCopy(null);
    try {
      if (action === 'details') {
        if (!(await revealOzonDetails(tabId))) throw new Error(l('Блок подробностей не найден', 'Details section not found'));
        await new Promise(r => setTimeout(r, 1600));
      }
      const p = await readOzonTab(tabId);
      setProduct(p);
      if (!p) throw new Error(l('Карточка товара не распознана', 'Product not detected'));
      if (action === 'details') {
        if (session?.active) await run('fas/ozon-add');
        setStatus(l('Подробности перечитаны. При необходимости прокрутите страницу ниже.', 'Details re-read. Scroll further on the page if needed.'));
      } else if (action === 'copy') {
        const value = formatOzonProducts([p], format);
        try {
          await copyTextToClipboard(value);
          setStatus(l('Скопировано', 'Copied'));
        } catch {
          setRetryCopy(value);
          setStatus(l('Текст готов. Нажмите «Копировать» снова.', 'Text ready. Tap Copy again.'));
        }
      } else {
        const manual = saveBlob(formatOzonProducts([p], format), 'ozon-' + p.sku + '.' + format, format);
        setStatus(manual ? l('Файл готов. Нажмите «Скачать» ниже.', 'File ready. Tap Download below.')
          : l('Экспорт запущен', 'Export started'));
      }
    } catch (e) { setStatus((e as Error).message); }
    finally { setBusy(false); }
  };
  return <section class="controls" aria-label="Ozon">
    <h2>Ozon · {l('товары', 'products')}</h2>
    {product === undefined ? <p class="muted small">{l('Проверка карточки…', 'Detecting product…')}</p> : product === null ? (
      listingPage ? <p class="muted small">{l('Выдача Ozon', 'Ozon listing')} · {listingPage === 'search' ? l('поиск', 'search') : listingPage === 'category' ? l('категория', 'category') : l('продавец', 'seller')}</p> :
      <p class="muted small">{l('Откройте карточку товара', 'Open a product page')}</p>
    ) : <>
      <div class="ozon-summary">
        <h3 class="ozon-title">{product.title}</h3>
      <WatchButton product={product} ru={lang==="ru"}/>
        <p class="muted small num">#{product.sku} · {money(product.cardPrice ?? product.price)}</p>
        {product.customsPayment && <p class="muted small">{l('Таможенный платёж Ozon', 'Ozon customs surcharge')}: ~{rub(product.customsPayment.amountRub)}</p>}
        {!!product.categoryPath?.length && <p class="muted small">{product.categoryPath.join(' › ')}</p>}
      </div>
      <details class="ozon-meta">
        <summary>{l('Данные товара', 'Product details')}</summary>
        <p class="muted small">{product.cardPriceLabel ?? l('Льготная цена', 'Discounted price')}: {money(product.cardPrice)} · {l('Обычная', 'Regular')}: {money(product.price)}</p>
        <p class="muted small">★ {product.rating ?? '—'} · {product.reviewCount ?? '—'} {l('отзывов', 'reviews')} · {product.seller?.name ?? '—'}</p>
        <p class="muted small">{l('Магазин', 'Seller')}: {product.seller?.name ?? '—'}{product.seller?.premium === true ? ' · Premium' : ''}</p>
        <p class="muted small">{l('Заказов магазина', 'Seller orders')}: {product.seller?.orders ?? '—'} · {l('Работает с Ozon', 'On Ozon')}: {product.seller?.tenure ?? '—'} · {l('Отзывов о магазине', 'Seller reviews')}: {product.seller?.reviewCountText ?? '—'}</p>
        <p class="muted small">{l('Средний рейтинг товаров продавца', 'Seller product average')}: {product.seller?.productAverageRating ?? '—'} · {l('Купили товар', 'Product purchases')}: {product.purchasesCount ?? '—'}</p>
        <p class="muted small">{l('Доставка', 'Delivery')}: {product.deliveries?.length ? product.deliveries.map(d => [d.method,d.etaText,d.costText].filter(Boolean).join(' · ')).join('; ') : '—'}</p>
        <p class="muted small">{l('Международная доставка', 'International shipping')}: {product.globalDelivery === true ? l('да', 'yes') : l('не установлено', 'unknown')}</p>
        {product.customsPayment && <p class="muted small">{l('Оценка Ozon, не окончательная сумма', 'Ozon estimate, not the final payment')}{product.currency === 'RUB' && product.price != null ? ' · ' + l('Цена + доплата', 'Price plus surcharge') + ': ' + rub(product.price + product.customsPayment.amountRub) : ''}</p>}
        <p class="muted small">{l('Характеристик', 'Specifications')}: {product.characteristics.length} · {l('Нет данных', 'Missing')}: {missingFields(product).length}</p>
      </details>
      <details class="ozon-meta">
        <summary>{l('Калькулятор таможни (РФ)', 'Customs estimate (Russia)')}</summary>
        <p class="muted small">{l('Расчёт для всей посылки по справке Ozon. Итог зависит от курса евро на таможне, веса и условий заказа; расчёт не заменяет сумму Ozon.', 'Estimate for the whole parcel, not a checkout quote. The customs-date EUR rate, weight and order conditions may change the result.')}</p>
        <div class="row">
          <label for="ozon-customs-price">{l('Стоимость посылки, ₽', 'Parcel declared value, RUB')}</label>
          <input id="ozon-customs-price" class="field" type="number" min="0" step="0.01"
            placeholder={product.currency === 'RUB' && product.price != null ? String(product.price) : ''}
            value={customsDeclaredRub} onInput={e => setCustomsDeclaredRub(e.currentTarget.value)} />
        </div>
        <div class="row">
          <label for="ozon-customs-rate">{l('Курс EUR/RUB', 'EUR/RUB rate')}</label>
          <input id="ozon-customs-rate" class="field" type="number" min="0.01" step="0.01"
            value={customsRate} onInput={e => setCustomsRate(e.currentTarget.value)} />
        </div>
        <div class="row">
          <label for="ozon-customs-weight">{l('Вес посылки с упаковкой, кг', 'Parcel gross weight, kg')}</label>
          <input id="ozon-customs-weight" class="field" type="number" min="0" step="0.01"
            value={customsParcelWeight} onInput={e => setCustomsParcelWeight(e.currentTarget.value)} />
        </div>
        {customsCalc && <p class="muted small" role="status">
          {customsCalc.totalRub !== null
            ? l('Расчётная пошлина и сбор', 'Estimated duty and fee') + ': ' + rub(customsCalc.totalRub)
            : l('Только по стоимости (вес не введён): от', 'Value-based lower bound (weight not entered): from') + ' ' + rub(customsCalc.valueOnlyRub)}
          {customsCalc.totalRub !== null && customsCalc.feeRub !== null ? ' · ' + l('сбор', 'fee') + ' ' + rub(customsCalc.feeRub) : ''}
        </p>}
        <p class="muted small">{l('Порог', 'Limit')}: {RU_CUSTOMS_RULES.valueLimitEur} € / {RU_CUSTOMS_RULES.weightLimitKg} {l('кг', 'kg')}. <a href={RU_CUSTOMS_RULES.sourceUrl} target="_blank" rel="noopener noreferrer">{l('Правила Ozon', 'Ozon rules')}</a></p>
      </details>
      <div class="actions">
        <button class="btn primary" disabled={busy} onClick={() => void current('copy')}>{l('Копировать', 'Copy')}</button>
        <button class="btn" disabled={busy} onClick={() => void current('download')}>{l('Скачать', 'Download')}</button>
      </div>
      <button class="btn" disabled={busy} onClick={() => void current('details')}>{l('Подгрузить подробности', 'Load details')}</button>
    </>}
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
    <div class="row">
      <label for="ozon-collect-listings">{l('Собирать из выдачи', 'Collect listing results')}</label>
      <span class="switch"><input id="ozon-collect-listings" type="checkbox" role="switch" checked={wantListing}
        disabled={busy} onChange={e => {
          const enabled = e.currentTarget.checked;
          setWantListing(enabled);
          if (session?.active) void run('fas/ozon-listing-mode', false, enabled);
        }}/><i /></span>
    </div>
    <p class="muted small"><button class="link" type="button" onClick={() => void browser.runtime.openOptionsPage()}>{l('Настроить очередь и скорость', 'Configure queue and pacing')}</button></p>
    {!!session?.active && <div class="ozon-summary" role="status" aria-live="polite">
      <p class="small"><strong>{!session.listingEnabled
        ? l('Запись активна · сбор выдачи выключен', 'Recording · listing collection off')
        : session.listingStats?.phase === 'collecting' ? l('● Собираем товары', '● Collecting products')
        : session.listingStats?.phase === 'scanning' && session.listingStats?.foundResults === false ? l('Выдача не найдена в разметке страницы', 'Listing widget not found on page')
        : session.listingStats?.phase === 'scanning' ? l('◌ Ищем товары на странице', '◌ Scanning current listing')
        : l('● Ожидаем новые товары при прокрутке', '● Waiting for new products on scroll')}</strong></p>
      <p class="muted small num">{l('Сохранено', 'Saved')}: <strong>{session.products.length}</strong> · {l('Магазинов', 'Stores')}: {session.sellers?.length ?? 0}
        {' · '}{l('Обнаружено', 'Discovered')}: {session.listingStats?.discovered ?? 0}
        {' · '}{l('В очереди', 'Queued')}: {session.listingStats?.queued ?? 0}/{queueLimit}</p>
      <p class="muted small num">{l('Запросы', 'Requests')}: {session.listingStats?.attempted ?? 0}
        {' · '}{l('Ошибки', 'Errors')}: {session.listingStats?.failed ?? 0}</p>
      {!!listingPage && !!session.listingEnabled && <div class="actions">
        <button class="btn" type="button" disabled={busy} onClick={() => void run('fas/ozon-listing-rescan')}>
          {l('Повторно проверить страницу', 'Scan page again')}
        </button>
      </div>}
      {!!listingPage && !!session.listingEnabled && (session.listingStats?.discovered ?? 0) === 0 &&
        <p class="muted small">{l('Если счётчик равен нулю, прокрутите страницу с товарами. Проверьте разрешение доступа к Ozon.', 'If zero, scroll the product listing and check Ozon access permission.')}</p>}
    </div>}
    <div class="row"><label for="ozon-format">{l('Формат', 'Format')}</label><select id="ozon-format" class="field" value={format} onChange={e => onFormat(e.currentTarget.value === 'json' ? 'json' : 'md')}><option value="md">Markdown</option><option value="json">JSON</option></select></div>
    {session?.active ? <>
      <div class="actions"><button class="btn primary" disabled={busy} onClick={() => void run('fas/ozon-stop')}>{l('Стоп и скачать', 'Stop & download')}</button>{product && <button class="btn" disabled={busy} onClick={() => void run('fas/ozon-add')}>{l('Обновить товар', 'Refresh product')}</button>}</div>
    </> : <button class="btn primary" disabled={busy} onClick={() => void start()}>{l('Начать запись', 'Start recording')}</button>}
    {(!!session?.products.length || !!session?.sellers?.length) && <button class="btn" disabled={busy} onClick={() => exportSession(session)}>{l('Скачать собранное', 'Export collected')}</button>}
    {!session?.active && (!!session?.products.length || !!session?.sellers?.length) && <button class="link" disabled={busy} onClick={() => { if (window.confirm(l('Удалить собранные товары из расширения?', 'Delete collected products from the extension?'))) void run('fas/ozon-clear'); }}>{l('Очистить запись', 'Clear recording')}</button>}
    {retryCopy !== null && <button class="btn primary" type="button" onClick={()=>{
      void copyTextToClipboard(retryCopy).then(()=>{
        setRetryCopy(null);setStatus(l('Скопировано','Copied'));
      },e=>setStatus(String((e as Error).message ?? e)));
    }}>{l('Копировать готовый текст','Copy prepared text')}</button>}
    {session?.active && session.lastError && <p class="warn small">{session.lastError}</p>}
    {status && <p class="muted small" role="status" aria-live="polite">{status}</p>}
    {backgroundUnavailable && <button class="btn" type="button" disabled={busy}
      onClick={() => browser.runtime.reload()}>
      {l('Перезапустить расширение', 'Restart extension')}
    </button>}
  </section>;
}
