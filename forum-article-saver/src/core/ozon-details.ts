import type { OzonDelivery, OzonSeller } from './ozon';

/** Extract only public merchant, delivery and product metrics from known Ozon widgets.
 * Never save arbitrary HTML/state, account details, location, recipient, address or cookies.
 */
type Dict = Record<string, unknown>;
const obj = (v: unknown): Dict => v && typeof v === 'object' && !Array.isArray(v) ? v as Dict : {};
const arr = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const str = (v: unknown): string | null => typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ') : null;
const text = (v: unknown): string | null => str(v) ?? str(obj(v).text) ?? str(obj(v).content) ?? str(obj(v).value);
function state(doc: Document, name: string): Dict {
  for (const el of doc.querySelectorAll('[id^="state-' + name + '-"][data-state]')) {
    try {
      const data = obj(JSON.parse(el.getAttribute('data-state') ?? ''));
      if (Object.keys(data).length) return data;
    } catch { /* Invalid page-provided state is ignored. */ }
  }
  return {};
}
export function metricCount(v: string | null): number | null {
  if (!v) return null;
  const match = v.replace(/[\u00a0\u202f\u2009]/g, ' ').trim().match(/^(\d+(?:[.,]\d+)?)\s*(тыс\.?|млн\.?|k|к|m)?(?:\s|$)/i);
  if (!match) return null;
  const n = Number(match[1]!.replace(',', '.'));
  const suffix = (match[2] ?? '').toLowerCase();
  const mult = /^(тыс|k|к)/.test(suffix) ? 1000 : /^(млн|m)/.test(suffix) ? 1_000_000 : 1;
  const count = Math.round(n * mult);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}
function score(v: string | null): number | null {
  const part = v?.match(/^\s*([0-5](?:[.,]\d{1,2})?)(?:\s|$)/)?.[1];
  if (!part) return null;
  const n = Number(part.replace(',', '.'));
  return Number.isFinite(n) && n <= 5 ? n : null;
}
function metrics(raw: unknown): { label: string; value: string }[] {
  return arr(raw).map(obj).map(x => ({
    label: text(x.title) ?? text(x.name) ?? text(x.label) ?? '',
    value: text(x.badge) ?? text(x.value) ?? text(x.subtitle) ?? text(x.description) ?? '',
  })).filter(x => x.label && x.value);
}
const metric = (f: {label:string;value:string}[], re: RegExp): string | null => f.find(x => re.test(x.label))?.value ?? null;
const visible = (s: string, label: RegExp): string | null => {
  const m = s.match(label);
  return m?.[1]?.trim() ?? null;
};
function sellerText(doc: Document): string {
  const roots = doc.querySelectorAll('[data-widget="webCurrentSeller"], [data-widget="webSellerInfo"], [data-widget="webSellerRating"], [data-widget="webSellerStats"]');
  return Array.from(roots).map(x => x.textContent ?? '').join(' ').replace(/\s+/g, ' ').slice(0, 5000);
}
export function extractSellerDetails(doc: Document, current: unknown): Partial<OzonSeller> {
  const seller = obj(current);
  const known = [seller, state(doc, 'webSellerInfo'), state(doc, 'webSellerRating'), state(doc, 'webSellerStats')];
  const factors = known.flatMap(x => [
    ...metrics(x.trustFactors), ...metrics(x.statistics), ...metrics(x.stats), ...metrics(x.metrics),
  ]);
  const body = sellerText(doc);
  const orders = metric(factors, /^(заказы|заказов|orders)$/i)
    ?? visible(body, /(?:^|\s)Заказов\s+(\d[\d\s.,\u202f]*\s*(?:K|к|тыс\.?|млн\.?)?)(?=\s|$)/i);
  const tenure = metric(factors, /(?:работает с\s*(?:ozon|озон)|на\s*(?:ozon|озон)|срок работы|on ozon)/i)
    ?? visible(body, /Работает с\s*(?:Ozon|Озон)\s+(\d{1,3}\s*(?:год[а-я]*|лет|месяц[а-я]*|дн[а-я]*))/i);
  const reviews = metric(factors, /(?:количество\s+отзывов|отзывов\s+о\s+магазине|seller reviews|review count)/i)
    ?? visible(body, /Количество отзывов\s+(\d[\d\s.,\u202f]*\s*(?:K|к|тыс\.?|млн\.?)?)(?=\s|$)/i);
  const average = metric(factors, /(?:средняя\s+оценка\s+товаров|average product rating)/i)
    ?? visible(body, /Средняя оценка товаров\s+([0-5](?:[.,]\d+)?\s+из\s+5)/i);
  const isPremium = typeof seller.isPremium === 'boolean' ? seller.isPremium :
    typeof seller.premium === 'boolean' ? seller.premium :
    /(?:Premium магазин|Премиум магазин|Premium seller)/i.test(body) ? true : null;
  const premiumDescription = body.match(/Это крупный магазин[^.!?]{0,180}(?:\.|!|\?)?\s*(?:Покупатели высоко оценивают[^.!?]{0,180}(?:\.|!|\?)?)?/i)?.[0]?.trim() ?? null;
  return {
    premium: isPremium, premiumDescription,
    orders: orders ?? null, ordersCount: metricCount(orders),
    tenure: tenure ?? null, reviewCount: metricCount(reviews),
    reviewCountText: reviews ?? null, productAverageRating: score(average),
  };
}
const methodRe = /Пункты выдачи Ozon|Пункт выдачи Ozon|Постаматы Ozon|Доставка курьером|Курьером|Самовывоз|Почта России|Ozon pickup points|Courier delivery/i;
const dateRe = /(?:(?:с|до)\s+)?\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+\d{4})?|(?:завтра|послезавтра|сегодня)/i;
const costRe = /Входит в заказ|Бесплатно|Free delivery|Included in order|\b\d[\d\s\u202f]*\s*₽/i;
const globalRe = /\bOzon Global\b|доставка из-за рубежа|товар из-за рубежа|международная доставка|international delivery/i;
function deliveryFromText(s: string): OzonDelivery | null {
  const method = s.match(methodRe)?.[0] ?? null;
  const eta = s.match(dateRe)?.[0] ?? null;
  const costText = s.match(costRe)?.[0] ?? null;
  const isGlobal = globalRe.test(s) ? true : null;
  if (!method && !eta && !costText && !isGlobal) return null;
  return {
    method, etaText: eta, costText,
    cost: costText?.includes('₽') ? metricCount(costText) : null,
    includedInOrder: /входит в заказ|included in order/i.test(costText ?? '') ? true : null,
    free: /бесплатно|free delivery/i.test(costText ?? '') ? true : null,
    global: isGlobal,
    /** Delivery date/pricing may depend on the viewer's location and session. */
    locationDependent: true,
  };
}
export function extractDelivery(doc: Document): OzonDelivery[] {
  const selectors = [
    '[data-widget="webDelivery"]', '[data-widget="webDeliveryMethods"]',
    '[data-widget="webDeliveryInfo"]', '[data-widget="webProductDelivery"]',
    '[data-widget="webShipping"]', '[data-widget="webDeliveryOptions"]',
    '[data-widget="webDeliveryDate"]', '[data-widget="webProductDeliveryInfo"]',
    '[id^="state-webDelivery-"]', '[id^="state-webDeliveryMethods-"]',
    '[id^="state-webDeliveryInfo-"]', '[id^="state-webProductDelivery-"]',
  ];
  const roots = doc.querySelectorAll(selectors.join(', '));
  const result: OzonDelivery[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    // Limit to the known delivery widget, not the page as a whole (which may
    // include the viewer's delivery address).
    const raw = (root.textContent ?? '').replace(/\s+/g, ' ').slice(0, 2500);
    // Data-state may contain structured delivery labels while the widget is not rendered.
    const data = root.getAttribute('data-state');
    const words: string[] = [];
    if (data) {
      try {
        const walk = (value: unknown, depth: number) => {
          if (depth > 5 || words.length > 150) return;
          if (typeof value === 'string') { if (value.length < 280) words.push(value); return; }
          if (Array.isArray(value)) { value.slice(0, 30).forEach(v => walk(v, depth + 1)); return; }
          const x = obj(value);
          // Whitelist only display fields; do not capture arbitrary private fields.
          for (const key of ['title','subtitle','text','caption','description','label','deliveryDate','deliveryTime','price','cost','method','name']) {
            if (key in x) walk(x[key], depth + 1);
          }
        };
        walk(JSON.parse(data), 0);
      } catch { /* Ignore malformed state. */ }
    }
    const candidate = deliveryFromText(raw + ' ' + words.join(' '));
    if (!candidate) continue;
    const key = [candidate.method,candidate.etaText,candidate.costText,candidate.global].join('|');
    if (!seen.has(key)) { seen.add(key); result.push(candidate); }
  }
  return result;
}
export function extractProductCounts(doc: Document): { purchasesCount: number | null; questionsCount: number | null } {
  const roots = doc.querySelectorAll('[data-widget="webSingleProductScore"], [data-widget="webReviewProductScore"], [data-widget="webProductStats"], [id^="state-webProductStats-"]');
  const body = Array.from(roots).map(x => x.textContent ?? '').join(' ').replace(/\s+/g, ' ');
  const purchases = visible(body, /(?:Купили|Покупок|Покупатели купили)\s+(\d[\d\s.,\u202f]*\s*(?:K|к|тыс\.?|млн\.?)?)(?=\s|$)/i);
  const questions = visible(body, /(?:Вопросов|Вопросы)\s+(\d[\d\s.,\u202f]*\s*(?:K|к|тыс\.?|млн\.?)?)(?=\s|$)/i);
  return { purchasesCount: metricCount(purchases), questionsCount: metricCount(questions) };
}