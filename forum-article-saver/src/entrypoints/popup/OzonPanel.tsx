import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { OZON_ORIGINS, formatOzonProducts, missingFields, type OzonFormat, type OzonProduct } from '../../core/ozon';
import { getOzonSession, type OzonSession } from '../../core/ozon-session';
import { readOzonTab, revealOzonDetails } from '../../core/pipeline';
import { saveBlob } from '../../core/run';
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
  useEffect(() => {
    let alive = true;
    void getOzonSession().then(s => { if (alive) setSession(s); }, () => {});
    const changed = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === 'local' && changes.ozonSession) setSession((changes.ozonSession.newValue as OzonSession | undefined) ?? null);
    };
    browser.storage.onChanged.addListener(changed);
    return () => { alive = false; browser.storage.onChanged.removeListener(changed); };
  }, []);
  useEffect(() => {
    setProduct(undefined);
    if (typeof tabId !== 'number') return;
    let alive = true;
    void readOzonTab(tabId).then(p => { if (alive) setProduct(p); }, () => { if (alive) setProduct(null); });
    return () => { alive = false; };
  }, [tabId]);

  const money = (v: number | null) => v === null ? '—' : v.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US') + (product?.currency === 'RUB' ? ' ₽' : product?.currency ? ' ' + product.currency : '');
  const exportSession = (s: OzonSession) => {
    if (!s.products.length) { setStatus(l('Нет собранных товаров', 'No collected products')); return; }
    const stamp = s.startedAt.replace(/[:.]/g, '-').slice(0, 19);
    saveBlob(formatOzonProducts(s.products, format), 'ozon-products-' + stamp + '.' + format, format);
    setStatus(l('Экспорт запущен; запись сохранена локально', 'Export started; recording retained locally'));
  };
  const run = async (type: 'fas/ozon-start' | 'fas/ozon-stop' | 'fas/ozon-add' | 'fas/ozon-clear', replace = false) => {
    setBusy(true); setStatus('');
    try {
      const r = await browser.runtime.sendMessage({ type, tabId: typeof tabId === 'number' ? tabId : undefined, replace }) as { session?: OzonSession | null; error?: string };
      if (r?.error || !r) throw new Error(r?.error ?? 'Background unavailable');
      const s = r.session ?? null; setSession(s);
      if (type === 'fas/ozon-stop' && s) exportSession(s);
    } catch (e) { setStatus((e as Error).message); }
    finally { setBusy(false); }
  };
  const start = async () => {
    const replace = !!session?.products.length;
    if (replace && !window.confirm(l('Начать новую запись и заменить предыдущую? Сначала экспортируйте её при необходимости.', 'Start a new recording and replace the previous one? Export it first if needed.'))) return;
    try {
      // Request only Ozon access, from the direct user gesture.
      if (!(await browser.permissions.request({ origins: OZON_ORIGINS }))) { setStatus(l('Нет разрешения на Ozon', 'Ozon permission denied')); return; }
      await run('fas/ozon-start', replace);
    } catch (e) { setStatus((e as Error).message); }
  };
  const current = async (action: 'copy' | 'download' | 'details') => {
    if (typeof tabId !== 'number') return;
    setBusy(true); setStatus('');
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
        await navigator.clipboard.writeText(formatOzonProducts([p], format));
        setStatus(l('Скопировано', 'Copied'));
      } else {
        saveBlob(formatOzonProducts([p], format), 'ozon-' + p.sku + '.' + format, format);
        setStatus(l('Экспорт запущен', 'Export started'));
      }
    } catch (e) { setStatus((e as Error).message); }
    finally { setBusy(false); }
  };
  return <section class="controls" aria-label="Ozon">
    <h2>Ozon · {l('товары', 'products')}</h2>
    <p class={session?.active ? 'ok' : 'warn'} role="status" aria-live="polite">
      {session?.active
        ? l('● Запись включена — на значке должно быть ', '● Recording enabled — icon count: ')
        : l('○ Автосбор выключен. Нажмите «Начать запись» ниже, чтобы счётчик рос.', '○ Auto-capture is off. Press Start recording below to enable the growing counter.')}
      {session?.active && <strong class="num">{session.products.length}</strong>}
    </p>
    {product === undefined ? <p class="muted">{l('Проверка карточки…', 'Detecting product…')}</p> : product === null ? <p class="muted">{l('Карточка не распознана или это не товар.', 'No product detected or not a product page.')}</p> : <>
      <p class="ok">{l('Карточка распознана', 'Product detected')} · {product.sku}</p>
      <b>{product.title}</b>
      <p>{product.cardPriceLabel ?? l('Льготная цена', 'Discounted price')}: <b>{money(product.cardPrice)}</b> · {l('Обычная', 'Regular')}: {money(product.price)}</p>
      <p class="muted small">★ {product.rating ?? '—'} · {product.reviewCount ?? '—'} {l('отзывов', 'reviews')} · {product.seller?.name ?? '—'}</p>
      <p class="muted small">{l('Характеристик', 'Specifications')}: {product.characteristics.length} · {l('Нет данных', 'Missing')}: {missingFields(product).length}</p>
      <div class="actions">
        <button class="btn primary" disabled={busy} onClick={() => void current('copy')}>{l('Копировать', 'Copy')}</button>
        <button class="btn" disabled={busy} onClick={() => void current('download')}>{l('Скачать', 'Download')}</button>
      </div>
      <button class="btn" disabled={busy} onClick={() => void current('details')}>{l('Подгрузить подробности', 'Load details')}</button>
      <p class="muted small">Alt+Shift+C · {l('копировать товар', 'copy product')}</p>
    </>}
    <div class="row"><label for="ozon-format">{l('Формат', 'Format')}</label><select id="ozon-format" class="field" value={format} onChange={e => onFormat(e.currentTarget.value === 'json' ? 'json' : 'md')}><option value="md">Markdown</option><option value="json">JSON</option></select></div>
    <p class={session?.active ? 'ok' : 'muted'}>{session?.active ? l('● Запись активна', '● Recording') : l('Запись выключена', 'Not recording')} · <strong class="num" aria-live="polite">{session?.products.length ?? 0}</strong> {l('товаров', 'products')}</p>
    {session?.active ? <>
      <p class="muted small">{l('Открывайте товары Ozon в любых вкладках. Поиск и каталог пропускаются.', 'Open Ozon products in any tab. Search and catalog are skipped.')}</p>
      <div class="actions"><button class="btn primary" disabled={busy} onClick={() => void run('fas/ozon-stop')}>{l('Стоп и скачать', 'Stop & download')}</button>{product && <button class="btn" disabled={busy} onClick={() => void run('fas/ozon-add')}>{l('Обновить товар', 'Refresh product')}</button>}</div>
    </> : <button class="btn primary" disabled={busy} onClick={() => void start()}>{l('Начать запись', 'Start recording')}</button>}
    {!!session?.products.length && <button class="btn" disabled={busy} onClick={() => exportSession(session)}>{l('Скачать собранное', 'Export collected')}</button>}
    {!session?.active && !!session?.products.length && <button class="link" disabled={busy} onClick={() => { if (window.confirm(l('Удалить собранные товары из расширения?', 'Delete collected products from the extension?'))) void run('fas/ozon-clear'); }}>{l('Очистить запись', 'Clear recording')}</button>}
    {session?.lastError && <p class="warn small">{session.lastError}</p>}
    {status && <p class="muted small" role="status">{status}</p>}
  </section>;
}
