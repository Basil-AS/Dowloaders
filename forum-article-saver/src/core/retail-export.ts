import {UAE_MARKETS,type UaePageCapture,type UaeProduct} from './uae-marketplaces';
import type {UaeSession} from './uae-session-model';
import {collectionFilename} from './collection-filename';
import {retailJsonSpec} from './retail-json-export';
import {buildJsonCollectionPagesWithManifest,formatJsonCollection,type JsonExportCountManifest} from './json-collection';
import {plainTextFromMarkdown} from './plain-text';
import {currencyCode,moscowDate,ratesMatchCaptureDay,rubleEquivalent,validExchangeRates,type ExchangeRates} from './exchange-rates';

export function priceLabel(p:UaeProduct,ru:boolean,currency:string){
  if(p.price!=null)return (p.priceBasis==='range_minimum'?(ru?'от ':'from '):'')+p.price.toLocaleString(ru?'ru-RU':'en-GB')+' '+currency;
  if(p.displayedPrice!=null)return (p.displayedPriceBasis==='minimum'?(ru?'от ':'from '):'')+p.displayedPrice.toLocaleString(ru?'ru-RU':'en-GB')+' '+currency+(p.displayedPriceBasis==='ya_pay'?(ru?' с Пэй':' with Pay'):p.displayedPriceBasis==='selected_option'?(ru?' (выбранный вариант)':' (selected option)'):p.displayedPriceBasis==='minimum'?'':(ru?' (условия неизвестны)':' (basis unknown)'));
  return '—';
}
export function retailMarkdownRow(x:UaeProduct,market:UaePageCapture['market'],ru:boolean,rates?:ExchangeRates|null){
  const currency=(UAE_MARKETS[market] as {currency?:string}).currency??'AED';
  const rateTable=rates&&validExchangeRates(rates,moscowDate())?rates:null;
  const code=currencyCode(x.currency??currency);
  const equivalent=rateTable&&x.price!=null&&x.priceBasis!=='range_minimum'?rubleEquivalent(x.price,code,rateTable):null;
  return [
    `## ${x.name}`,``,x.sku?`- SKU: ${x.sku}`:'',`- ${ru?'Цена':'Price'}: ${priceLabel(x,ru,x.currency??currency)}`,
    equivalent==null?'':`- ${ru?'Ориентировочно в рублях':'Indicative RUB equivalent'}: ≈ ${equivalent.toLocaleString(ru?'ru-RU':'en-GB',{maximumFractionDigits:2})} ₽`,
    x.payPrice!=null?`- ${ru?'С Пэй':'With Pay'}: ${x.payPrice} RUB`:'',x.discountPrice!=null?`- ${ru?'Цена со скидкой (условия отдельно)':'Discounted price (separate conditions)'}: ${x.discountPrice} RUB`:'',x.basePrice!=null?`- ${ru?'Базовая цена виджета':'Widget base price'}: ${x.basePrice} RUB`:'',x.sellerName?`- ${ru?'Продавец':'Seller'}: ${x.sellerName}`:'',x.sellerRating!=null?`- ${ru?'Рейтинг продавца':'Seller rating'}: ${x.sellerRating}`:'',x.sellerTenureLabel?`- ${ru?'Срок работы продавца':'Seller tenure'}: ${x.sellerTenureLabel}`:'',x.sellerOrdersLabel?`- ${ru?'Заказы продавца':'Seller orders'}: ${x.sellerOrdersLabel}`:'',x.purchasesCount!=null?`- ${ru?'Покупок':'Purchases'}: ${x.purchasesCount}`:x.purchasesLabel?`- ${ru?'Покупки (как на сайте)':'Purchases (as displayed)'}: ${x.purchasesLabel}`:'',x.questionsCount!=null?`- ${ru?'Вопросов':'Questions'}: ${x.questionsCount}`:'',...(x.couponLabels??[]).map(v=>`- ${ru?'Метка акции (условия отдельно)':'Promotion label (terms unknown)'}: ${v}`),...(x.deliveries??[]).map(d=>`- ${ru?'Доставка':'Delivery'} (${d.type}): ${d.dateFrom??'—'} – ${d.dateTo??'—'}`),...(x.deliveryCosts??[]).map(d=>`- ${ru?'Стоимость доставки':'Shipping cost'}: ${d.amount} ${d.currency} (${d.type})`),...(x.shippingDetails?.handlingTime?.unit? [`- ${ru?'Обработка':'Handling'}: ${x.shippingDetails.handlingTime.min??'—'}–${x.shippingDetails.handlingTime.max??'—'} ${x.shippingDetails.handlingTime.unit}`]:[]),...(x.shippingDetails?.transitTime?.unit? [`- ${ru?'Перевозка':'Transit'}: ${x.shippingDetails.transitTime.min??'—'}–${x.shippingDetails.transitTime.max??'—'} ${x.shippingDetails.transitTime.unit}`]:[]),x.originalPrice!=null?`- ${ru?'Старая цена':'Original price'}: ${x.originalPrice} ${x.currency??currency}`:'',x.brand?`- ${ru?'Бренд':'Brand'}: ${x.brand}`:'',
    x.availability?`- ${ru?'Наличие':'Availability'}: ${x.availability}`:'',x.rating!=null?`- ${ru?'Рейтинг':'Rating'}: ${x.rating}${x.reviewCount!=null?` (${x.reviewCount})`:''}${x.ratingScope==='unknown'?(ru?' (охват не подтверждён)':' (scope unconfirmed)'):''}`:'',
    ...(x.optionGroups??[]).flatMap(g=>g.options.map(o=>`- ${g.name??(ru?'Вариант':'Option')}: ${o.label}${o.selected?(ru?' (выбран)':' (selected)'):''}`)),x.reviewCountLabel?`- ${ru?'Отзывы (как на сайте)':'Reviews (as displayed)'}: ${x.reviewCountLabel}`:'',x.description?`- ${ru?'Описание':'Description'}: ${x.description}`:'',x.composition?`- ${ru?'Состав':'Ingredients'}: ${x.composition}`:'',...(x.images??(x.image?[x.image]:[])).map(url=>`- ${ru?'Фото':'Image'}: ${url}`),x.ratingCount!=null?`- ${ru?'Оценок':'Ratings'}: ${x.ratingCount}`:'',...Object.entries(x.specifications).map(([k,v])=>`- ${k}: ${v}`),x.sourceUrl?`- ${ru?'Источник выдачи':'Listing source'}: ${x.sourceUrl}`:'',`- URL: ${x.url}`
  ].filter(Boolean).join('\n');
}
export function retailMarkdownHeader(p:Pick<UaePageCapture,'shop'|'title'|'pageType'|'observedAt'>,count:number,ru:boolean,rates?:ExchangeRates|null){
  const rateTable=ratesMatchCaptureDay(rates,p.observedAt)?rates:null;
  const source=rateTable?.source==='frankfurter'?'Frankfurter':rateTable?.source==='exchange-rate-api'?'ExchangeRate-API':(ru?'Банк России':'Bank of Russia')+(rateTable?.provider?(ru?' (зеркало)':' (mirror)'):'');
  const note=rateTable?`${ru?'Курс для ориентировочного пересчёта':'Indicative conversion rate'}: ${source} · ${rateTable.effectiveDate}${rateTable.cached?(ru?' · кэш':' · cached'):''} · ${ru?'без учёта комиссии':'excluding fees'}`:'';
  return [`# ${p.shop} · ${p.title}`,``,`${ru?'Тип страницы':'Page type'}: ${p.pageType}`,`${ru?'Собрано':'Collected'}: ${p.observedAt}`,`${ru?'Товаров на открытой странице':'Products on the open page'}: ${count}`,note,``].filter(Boolean).join('\n')+'\n';
}
export function renderRetailExport(p:UaePageCapture,format:'md'|'txt'|'json'|'toon',ru:boolean,rates?:ExchangeRates|null){
  const matchingRates=ratesMatchCaptureDay(rates,p.observedAt)?rates:null;
  if((format==='json'||format==='toon'))return formatJsonCollection(retailJsonSpec(p,undefined,matchingRates),format)+'\n';
  const markdown=retailMarkdownHeader(p,p.products.length,ru,matchingRates)+p.products.map(x=>retailMarkdownRow(x,p.market,ru,matchingRates)+'\n').join('');
  return format==='txt'?plainTextFromMarkdown(markdown):markdown;
}

export function retailRecordingCapture(s:UaeSession,title?:string):UaePageCapture|null{
  if(!s.products.length)return null;
  const shop=UAE_MARKETS[s.market].label;
  const failed=s.tasks.filter(t=>t.state==='failed').length;
  return {market:s.market,shop,pageType:'listing',sourceUrl:s.sourceUrl,title:title??shop,observedAt:s.startedAt,products:s.products,
    warnings:failed?[failed+' product detail requests failed.']:[]};
}
export async function prepareRetailExport(value:UaePageCapture,format:'md'|'txt'|'json'|'toon',ru:boolean,session?:UaeSession,rates?:ExchangeRates|null){
  if(!value.products.length)throw Error('EMPTY_RECORDING');
  const name=collectionFilename({site:UAE_MARKETS[value.market].label,items:value.products.map(p=>({title:p.name,id:p.sku??p.url})),
    startedAt:session?.startedAt??value.observedAt},format,ru);
  let data:string|Blob,countManifest:JsonExportCountManifest|undefined;
  if((format==='json'||format==='toon')){
    const spec=retailJsonSpec(value,session,rates);
    const result=await buildJsonCollectionPagesWithManifest({...spec,count:spec.rows.length,pages:[spec.rows]}, {
      ...(session?{status:session.active?(session.paused?'paused':'running'):'stopped'}:{}),scope:`${value.market}:${value.pageType}`,
      revision:session?.generation??value.observedAt,
    },undefined,format);
    data=result.blob;countManifest=result.manifest;
  }else data=renderRetailExport(value,format,ru,rates);
  return {data,name,...(countManifest?{countManifest}:{})};
}
