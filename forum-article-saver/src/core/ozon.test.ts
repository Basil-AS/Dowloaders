import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { formatOzonProducts, mergeOzonProduct, ozonSku, parseOzonProduct } from './ozon';

const examples = [
  ['2608376481',496,551,4.9,206309,'KARIDMIT',4.9,9],
  ['4934846564',362,369,4.8,3911,'Ozon fresh',null,5],
  ['5987907020',104245,109376,5,2,'Brand Store',4.9,44],
  ['1901543229',791,896,4.9,2366,'Яндекс Фабрика',4.9,16],
  ['1178707479',171,182,4.9,16777,'Ahmad Tea',4.9,11],
  ['1618457656',501,509,4.9,168686,'Ozon fresh',null,8],
  ['1870455768',1391,1434,4.9,391545,'Ozon Россия',4.9,12],
  ['287291675',95,102,5,142712,'Рельеф-Центр',4.9,7],
  ['5937811854',14327,14982,5,5,'Warm Wind',4.9,28],
  ['2873857743',304,309,4.9,30072,'Ozon fresh',null,10],
  ['2308575872',599,665,4.9,82385,'Бьютолоджи',4.9,9],
] as const;

function fixture(row: typeof examples[number] = examples[2]) {
  const [sku, card, price, rating, reviews, seller, sellerRating, specCount] = row;
  const doc = new Window().document as unknown as Document;
  const url = new URL('https://www.ozon.ru/product/item-' + sku + '/?at=tracking');
  const ld = doc.createElement('script'); ld.type = 'application/ld+json';
  ld.textContent = JSON.stringify({ '@type': 'Product', sku, url: url.href, name: 'Product ' + sku, description: 'Description', aggregateRating: { ratingValue: String(rating), reviewCount: String(reviews) }, offers: { price: String(price), priceCurrency: 'RUB' }, additionalProperty: Array.from({length:specCount}, (_,i) => ({name:'Spec '+i,value:['Value '+i]})) });
  doc.body.append(ld);
  const state = (name: string, value: unknown) => {
    const el = doc.createElement('div'); el.id = 'state-' + name + '-123-default-1'; el.setAttribute('data-state', JSON.stringify(value)); doc.body.append(el); return el;
  };
  state('webProductMainWidget', {sku});
  state('webPrice', {cardPrice:card.toLocaleString('ru-RU')+' ₽',price:price.toLocaleString('ru-RU')+' ₽',lexemes:{withOzonCard:'С банками'},isAvailable:true});
  state('webCurrentSeller',{sellerCell:{centerBlock:{title:{text:seller}}},rating:sellerRating===null?undefined:{title:{text:String(sellerRating)}},trustFactors:[{title:{text:'Заказы'},badge:{text:'977'}}]});
  return {doc,url,state};
}
describe('Ozon product extraction', () => {
  for (const row of examples) it('reads SKU ' + row[0] + ' using minimized HAR field shapes', () => {
    const {doc,url} = fixture(row);
    const p = parseOzonProduct(doc,url)!;
    expect(p).toMatchObject({sku:row[0],cardPrice:row[1],price:row[2],rating:row[3],reviewCount:row[4],cardPriceLabel:'С банками',seller:{name:row[5],rating:row[6],tenure:null},composition:null});
    expect(p.characteristics).toHaveLength(row[7]);
    expect(p.url).not.toContain('?');
  });
  it('rejects non-product pages, lookalike domains and stale SPA state', () => {
    const {doc,url} = fixture();
    for (const u of ['https://www.ozon.ru/search/?text=x','https://www.ozon.ru/product/item-123/reviews/','https://ozon.ru.evil.test/product/123/','https://www.ozon.ru/product/123/']) expect(parseOzonProduct(doc,new URL(u))).toBeNull();
    expect(ozonSku(url)).toBe('5987907020');
  });
  it('keeps composition distinct from composition features; merges enrichment without duplicates', () => {
    const {doc,url,state} = fixture();
    const before = parseOzonProduct(doc,url)!;
    state('webDescription',{composition:'Aqua, glycerin'});
    const after = parseOzonProduct(doc,url)!;
    expect(after.composition).toBe('Aqua, glycerin');
    expect(mergeOzonProduct(after,before).composition).toBe(after.composition);
    expect(JSON.parse(formatOzonProducts([after],'json')).products[0].cardPrice).toBe(104245);
    expect(formatOzonProducts([after],'md')).toContain('С банками');
  });
  it('uses explicit visible payment labels if hydration removed widget state', () => {
    const {doc,url} = fixture();
    doc.querySelector('[id^="state-webPrice-"]')?.remove();
    const el = doc.createElement('div'); el.setAttribute('data-widget','webPrice');
    el.innerHTML = '<div><span class="tsHeadline600Large">104 245 ₽</span> <span>С банками</span></div><div><span class="tsHeadline500Medium">109 376 ₽</span> <span>С другими банками</span></div>';
    doc.body.append(el);
    const p = parseOzonProduct(doc,url)!;
    expect(p.cardPrice).toBe(104245); expect(p.cardPriceLabel).toBe('С банками'); expect(p.price).toBe(109376);
  });
  it('treats rich Ozon descriptions as inert text and excludes markup', () => {
    const {doc,url,state} = fixture();
    state('webDescription', {description:'<p>First <strong>bold</strong></p><script>window.injected = true</script><p>Second</p><iframe src="https://evil.example/"></iframe>'});
    const p = parseOzonProduct(doc,url)!;
    expect(p.description).toContain('First bold');
    expect(p.description).toContain('Second');
    expect(p.description).not.toContain('window.injected');
    expect(p.description).not.toContain('iframe');
  });
  it('does not infer card price from schema.org standard offer', () => {
    const {doc,url} = fixture();
    doc.querySelector('[id^="state-webPrice-"]')?.remove();
    const p = parseOzonProduct(doc,url)!;
    expect(p.cardPrice).toBeNull(); expect(p.price).toBe(109376);
  });
});
