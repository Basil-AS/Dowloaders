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
  const match = v.replace(/[\u00a0\u202f\u2009]/g, ' ').trim().match(/^(\d+(?: \d{3})*(?:[.,]\d+)?)\s*(тыс\.?|млн\.?|k|к|m)?(?:\s|$)/i);
  if (!match) return null;
  const n = Number(match[1]!.replace(/ /g,'').replace(',', '.'));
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
  const premiumIcon = text(obj(obj(obj(seller.sellerCell).centerBlock).titleIcon).icon);
  const isPremium = typeof seller.isPremium === 'boolean' ? seller.isPremium :
    typeof seller.premium === 'boolean' ? seller.premium :
    /premium/i.test(premiumIcon ?? '') || /(?:Premium магазин|Премиум магазин|Premium seller)/i.test(body) ? true : null;
  const header = obj(obj(seller.header).badge);
  const followers = text(obj(header.subscribed).text) ?? text(obj(header.unsubscribed).text);

  const premiumDescription = body.match(/Это крупный магазин[^.!?]{0,180}(?:\.|!|\?)?\s*(?:Покупатели высоко оценивают[^.!?]{0,180}(?:\.|!|\?)?)?/i)?.[0]?.trim() ?? null;
  return {
    premium: isPremium, premiumDescription,
    orders: orders ?? null, ordersCount: metricCount(orders),
    tenure: tenure ?? null, reviewCount: metricCount(reviews),
    reviewCountText: reviews ?? null, productAverageRating: score(average),
    subscribersCount: metricCount(followers), subscribersText: followers,

  };
}
const methodRe = /Курьерской службой партнёра|Курьерской службой|Пункты выдачи Ozon|Пункт выдачи Ozon|Постаматы Ozon|Доставка курьером|Курьером|Самовывоз|Почта России|Ozon pickup points|Courier delivery/i;
const dateRe = /(?:(?:с|до)\s+)?\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+\d{4})?|(?:завтра|послезавтра|сегодня)/i;
const costRe = /Входит в заказ|Бесплатно|Free delivery|Included in order|\b\d[\d\s\u202f]*\s*₽/i;
const globalRe = /\bOzon Global\b|(?:условия\s+)?доставк[аи]\s+из-за\s+рубежа|товар из-за рубежа|международная доставка|international delivery/i;
function deliveryFromText(s: string): OzonDelivery | null {
  const method = s.match(methodRe)?.[0] ?? null;
  const eta = s.match(dateRe)?.[0] ?? null;
  const costText = s.match(costRe)?.[0] ?? null;
  const isGlobal = globalRe.test(s) ? true : null;
  if (!method && !eta && !costText && !isGlobal) return null;
  return {
    method, etaText: eta, costText,
    cost: costText?.includes('₽') ? Number(costText.replace(/[\u00a0\u202f\u2009\s₽]/g, '')) || null : null,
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
  // Ozon currently renders delivery cards under webPdpGrid, even when
  // state-webDelivery is literally "{}". Parse just the small visible
  // method/estimate/cost card, not the surrounding account/destination UI.
  for (const root of doc.querySelectorAll('[data-widget="webPdpGrid"]')) {
    if (result.length >= 12) break;
    const rootText = (root.textContent ?? '').replace(/\s+/g,' ');
    const global = globalRe.test(rootText);
    if (!/доставк|пункты выдачи|курьерск|pickup|courier/i.test(rootText)) continue;
    for (const node of root.querySelectorAll('span,div')) {
      if (result.length >= 12) break;
      if (node.childElementCount > 0) continue;
      const label = (node.textContent ?? '').replace(/\s+/g,' ').trim();
      if (label.length > 65 || !methodRe.test(label)) continue;
      let card: Element | null = node;
      for (let depth=0; depth < 6 && card && card !== root; depth++,card=card.parentElement) {
        const part = (card.textContent ?? '').replace(/\s+/g,' ').trim();
        if (part.length > 260) break;
        if (!methodRe.test(part) || !dateRe.test(part) || !costRe.test(part)) continue;
        const candidate = deliveryFromText(part);
        if (!candidate || !candidate.method) continue;
        if (global) candidate.global = true;
        const key = [candidate.method,candidate.etaText,candidate.costText].join('|');
        if (!seen.has(key)) { seen.add(key);result.push(candidate); }
        break;
      }
    }
  }
  // Some cards expose only an ETA next to the purchase button. Keep just
  // the explicit date, not the cart state, address, price or buyer information.
  for(const root of doc.querySelectorAll('[data-widget="webAddToCart"]')){
    const eta=(root.textContent??'').match(/(?:Доставим|Доставка)\s*[:–—]?\s*(сегодня|завтра|послезавтра|(?:с\s+|до\s+)?\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+\d{4})?)/i)?.[1];
    if(eta&&!result.some(d=>d.etaText?.toLowerCase()===eta.toLowerCase()))result.push({method:null,etaText:eta,costText:null,cost:null,includedInOrder:null,free:null,global:null,locationDependent:true});
  }
  return result;
}
export function extractProductCounts(doc: Document): { purchasesCount: number | null; questionsCount: number | null } {
  const roots = doc.querySelectorAll('[data-widget="webSingleProductScore"], [data-widget="webReviewProductScore"], [data-widget="webProductStats"], [id^="state-webProductStats-"]');
  const body = Array.from(roots).map(x => x.textContent ?? '').join(' ').replace(/\s+/g, ' ');
  const stats=state(doc,'webProductStats');
  const purchases = text(stats.purchasesCount)??(typeof stats.purchasesCount==='number'?String(stats.purchasesCount):null)??visible(body, /(?:Купили|Покупок|Покупатели купили)\s+(\d[\d\s.,\u202f]*\s*(?:K|к|тыс\.?|млн\.?)?)(?=\s|$)/i)??visible(body, /(\d[\d\s.,\u202f]*\s*(?:K|к|тыс\.?|млн\.?)?)\s+(?:купили|покупок)(?=\s|$|[.,])/i);
  const questionText = text(state(doc, 'webQuestionCount').text)
    ?? Array.from(doc.querySelectorAll('[data-widget="webQuestionCount"]')).map(x => x.textContent ?? '').join(' ');
  const questions = visible(body + ' ' + questionText, /(?:Вопросов|Вопросы|\d+\s+вопросов?)(?:\s*[:–—]?\s*(\d[\d\s.,\u202f]*\s*(?:K|к|тыс\.?|млн\.?)?))?/i)
    ?? questionText.match(/(\d[\d\s.,\u202f]*\s*(?:K|к|тыс\.?|млн\.?)?)\s+вопрос(?:ов|а)?/i)?.[1] ?? null;
  return { purchasesCount: metricCount(purchases), questionsCount: metricCount(questions) };
}

/** Public merchant verification section in the already-open store popup.
 * Read only the immediately associated cellList; never scrape generic
 * brand carousels, search results, legal contact blocks or raw page state.
 */
export function extractOzonVerifiedBrands(doc: Document): string[] | null {
  for (const header of doc.querySelectorAll('[data-widget="textWidget"], [data-widget="textBlock"]')) {
    if ((header.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase() !== 'проверенные бренды магазина') continue;
    let sibling = header.nextElementSibling;
    for (let i = 0; sibling && i < 3; i++, sibling = sibling.nextElementSibling) {
      if (sibling.getAttribute('data-widget') !== 'cellList') continue;
      const seen = new Set<string>();
      const brands: string[] = [];
      for (const span of sibling.querySelectorAll('span')) {
        if (span.childElementCount || brands.length >= 100) continue;
        const name = (span.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!name || name.length > 80 || !/[\p{L}]/u.test(name)) continue;
        const key = name.toLocaleLowerCase('ru-RU');
        if (seen.has(key)) continue;
        seen.add(key);
        brands.push(name);
      }
      return brands;
    }
  }
  return null;
}

/** Merchant profile page: separate source for public shop reputation, not product ratings.
 * Parse explicit sellerTransparency state and exact public metric labels.
 * Never export arbitrary user-profile, tracking, address or HTML data.
 */
export function parseOzonSellerPage(doc: Document, pageUrl: URL): OzonSeller | null {
  if (pageUrl.protocol !== 'https:' ||
      !(pageUrl.hostname === 'ozon.ru' || pageUrl.hostname.endsWith('.ozon.ru')) ||
      !/^\/seller\/[a-z0-9_-]+\/?$/i.test(pageUrl.pathname)) return null;
  const profile = state(doc,'sellerTransparency');
  const name = text(profile.title);
  if (!name || name.length > 160) return null;
  const badges = arr(profile.badges).map(obj);
  const iconText = (icon: RegExp): string | null => {
    const badge = badges.find(b => icon.test(text(b.leftIcon) ?? ''));
    return badge ? text(badge.text) : null;
  };
  const ratingText = iconText(/star/i);
  const ordersBadge = iconText(/box|order/i);
  const reviewBadge = iconText(/speech|review/i);
  const premiumIcon = badges.some(b => /premium/i.test(text(b.leftIcon) ?? ''));
  // These labels are unique to the public shop summary. Take only the
  // matched value, never arbitrary enclosing HTML or nearby address strings.
  // Adjacent DOM spans often render visually separated but textContent
  // concatenates their values (e.g. "Работает с Ozon2 года").
  // Read only short rendered leaf labels to preserve the real boundaries.
  const leaves: string[] = [];
  let length = 0;
  for (const element of doc.body?.querySelectorAll('span,div,p,li') ?? []) {
    if (element.childElementCount) continue;
    const value = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!value || value.length > 200) continue;
    leaves.push(value);
    length += value.length + 1;
    if (length > 50000) break;
  }
  const body = leaves.join(' ');
  const label = (pattern: RegExp): string | null => body.match(pattern)?.[1]?.trim() ?? null;
  const tenure = label(/Работает с\s+Ozon\s+(\d{1,3}\s*(?:лет|год[а-я]*|месяц[а-я]*|дн[а-я]*))/i);
  const orders = label(/(?:^|\s)Заказов\s+(\d+(?:[.,]\d+)?\s*(?:K|к|тыс\.?|млн\.?)?)(?=\s|$)/i)
    ?? ordersBadge?.match(/(\d+(?:[.,]\d+)?\s*(?:K|к|тыс\.?|млн\.?)?)/i)?.[1] ?? null;
  const reviews = label(/Количество отзывов\s+(\d+(?:[.,]\d+)?\s*(?:K|к|тыс\.?|млн\.?)?)(?=\s|$)/i)
    ?? reviewBadge?.match(/(\d+(?:[.,]\d+)?\s*(?:K|к|тыс\.?|млн\.?)?)/i)?.[1] ?? null;
  const average = label(/Средняя оценка товаров\s+([0-5](?:[.,]\d+)?\s+из\s+5)/i);
  const premiumText = body.match(/Это крупный магазин[^.!?]{0,180}[.!?]?\s*Покупатели высоко оценивают[^.!?]{0,160}[.!?]?/i)?.[0]?.trim() ?? null;
  const canonical = new URL(pageUrl.pathname.endsWith('/') ? pageUrl.pathname : pageUrl.pathname + '/', pageUrl.origin).href;
  const sellerId = arr(profile.buttons).map(obj).map(b => obj(b.favoriteButton).id)
    .find(v => (typeof v === 'string' || typeof v === 'number') && /^\d+$/.test(String(v)));
  return {
    name, url:canonical, sellerId: sellerId == null ? null : String(sellerId),
    rating:score(ratingText), orders, ordersCount:metricCount(orders),
    tenure, reviewCount:metricCount(reviews), reviewCountText:reviews,
    productAverageRating:score(average), premium:premiumIcon || /Premium магазин/i.test(body) ? true : null,
    premiumDescription:premiumText,
    verifiedBrands: extractOzonVerifiedBrands(doc),
  };
}
