import { useEffect,useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { readUaeTab } from '../../core/pipeline';
import { UAE_MARKETS,uaeListingMarket,type UaeMarketId,type UaePageCapture,type UaeProduct } from '../../core/uae-marketplaces';
import { getUaeSession } from '../../core/uae-session';
import type { UaeSession } from '../../core/uae-session-model';
import { deliverExport,deliveryLabel } from '../../core/export-delivery';
import { collectionFilename } from '../../core/collection-filename';
import { copyTextToClipboard } from '../../core/clipboard';
import { formatCompactProduct, formatCompactProductForAi } from '../../core/compact-product';
import type { Lang } from '../../core/types';
import {RETAIL_FIELDS,YANDEX_FIELDS,DIGITAL_FIELDS,withCommerceQuality,qualityCoverage} from '../../core/commerce-quality';
import {foreignCurrencies,useExchangeRates,RubleEquivalent,ExchangeRateNote} from '../../ui/CurrencyPreview';

function retailFields(market:UaeMarketId){return market==='yandexmarket'?YANDEX_FIELDS:market==='ggsel'||market==='plati'?DIGITAL_FIELDS:RETAIL_FIELDS;}
function priceLabel(p:UaeProduct,ru:boolean,currency:string){
  if(p.price!=null)return (p.priceBasis==='range_minimum'?(ru?'от ':'from '):'')+p.price.toLocaleString(ru?'ru-RU':'en-GB')+' '+currency;
  if(p.displayedPrice!=null)return (p.displayedPriceBasis==='minimum'?(ru?'от ':'from '):'')+p.displayedPrice.toLocaleString(ru?'ru-RU':'en-GB')+' '+currency+(p.displayedPriceBasis==='ya_pay'?(ru?' с Пэй':' with Pay'):p.displayedPriceBasis==='selected_option'?(ru?' (выбранный вариант)':' (selected option)'):p.displayedPriceBasis==='minimum'?'':(ru?' (условия неизвестны)':' (basis unknown)'));
  return '—';
}
function render(p:UaePageCapture,format:'md'|'json',ru:boolean){
  const currency=(UAE_MARKETS[p.market] as {currency?:string}).currency??'AED';
  if(format==='json'){const products=p.products.map(x=>withCommerceQuality(x,retailFields(p.market)));return JSON.stringify({...p,products,qualityCoverage:qualityCoverage(products)},null,2)+'\n';}
  const rows=p.products.map((x:UaeProduct)=>[
    `## ${x.name}`,``,x.sku?`- SKU: ${x.sku}`:'',`- ${ru?'Цена':'Price'}: ${priceLabel(x,ru,x.currency??currency)}`,
    x.payPrice!=null?`- ${ru?'С Пэй':'With Pay'}: ${x.payPrice} RUB`:'',x.discountPrice!=null?`- ${ru?'Цена со скидкой (условия отдельно)':'Discounted price (separate conditions)'}: ${x.discountPrice} RUB`:'',x.basePrice!=null?`- ${ru?'Базовая цена виджета':'Widget base price'}: ${x.basePrice} RUB`:'',x.sellerName?`- ${ru?'Продавец':'Seller'}: ${x.sellerName}`:'',x.sellerRating!=null?`- ${ru?'Рейтинг продавца':'Seller rating'}: ${x.sellerRating}`:'',x.sellerTenureLabel?`- ${ru?'Срок работы продавца':'Seller tenure'}: ${x.sellerTenureLabel}`:'',x.sellerOrdersLabel?`- ${ru?'Заказы продавца':'Seller orders'}: ${x.sellerOrdersLabel}`:'',x.purchasesCount!=null?`- ${ru?'Покупок':'Purchases'}: ${x.purchasesCount}`:x.purchasesLabel?`- ${ru?'Покупки (как на сайте)':'Purchases (as displayed)'}: ${x.purchasesLabel}`:'',x.questionsCount!=null?`- ${ru?'Вопросов':'Questions'}: ${x.questionsCount}`:'',...(x.couponLabels??[]).map(v=>`- ${ru?'Метка акции (условия неизвестны)':'Promotion label (terms unknown)'}: ${v}`),...(x.deliveries??[]).map(d=>`- ${ru?'Доставка':'Delivery'} (${d.type}): ${d.dateFrom??'—'} – ${d.dateTo??'—'}`),x.originalPrice!=null?`- ${ru?'Старая цена':'Original price'}: ${x.originalPrice} ${x.currency??currency}`:'',x.brand?`- ${ru?'Бренд':'Brand'}: ${x.brand}`:'',
    x.availability?`- ${ru?'Наличие':'Availability'}: ${x.availability}`:'',x.rating!=null?`- ${ru?'Рейтинг':'Rating'}: ${x.rating}${x.reviewCount!=null?` (${x.reviewCount})`:''}${x.ratingScope==='unknown'?(ru?' (охват не подтверждён)':' (scope unconfirmed)'):''}`:'',
    ...(x.optionGroups??[]).flatMap(g=>g.options.map(o=>`- ${g.name??(ru?'Вариант':'Option')}: ${o.label}${o.selected?(ru?' (выбран)':' (selected)'):''}`)),x.reviewCountLabel?`- ${ru?'Отзывы (как на сайте)':'Reviews (as displayed)'}: ${x.reviewCountLabel}`:'',x.description?`- ${ru?'Описание':'Description'}: ${x.description}`:'',x.composition?`- ${ru?'Состав':'Ingredients'}: ${x.composition}`:'',...(x.images??(x.image?[x.image]:[])).map(url=>`- ${ru?'Фото':'Image'}: ${url}`),x.ratingCount!=null?`- ${ru?'Оценок':'Ratings'}: ${x.ratingCount}`:'',...Object.entries(x.specifications).map(([k,v])=>`- ${k}: ${v}`),x.sourceUrl?`- ${ru?'Источник выдачи':'Listing source'}: ${x.sourceUrl}`:'',`- URL: ${x.url}`
  ].filter(Boolean).join('\n'));
  return [`# ${p.shop} · ${p.title}`,``,`${ru?'Тип страницы':'Page type'}: ${p.pageType}`,`${ru?'Собрано':'Collected'}: ${p.observedAt}`,`${ru?'Товаров на открытой странице':'Products on the open page'}: ${p.products.length}`,``,...rows].join('\n')+'\n';
}
export function UaePanel({market,tabId,lang,format}:{market:UaeMarketId;tabId:number|null|undefined;lang:Lang;format:'md'|'json'}){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  const ask=useConfirmDialog();
  const [page,setPage]=useState<UaePageCapture|null|undefined>(undefined),[session,setSession]=useState<UaeSession|null>(null),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
  const read=async()=>{if(typeof tabId!=='number')return null;const p=await readUaeTab(tabId);if(!p)throw Error(l('Не удалось прочитать страницу','Could not read this page'));return p;};
  useEffect(()=>{let live=true;setPage(undefined);setStatus('');void read().then(p=>{if(live)setPage(p);},e=>{if(live){setPage(null);setStatus(String(e?.message??e));}});return()=>{live=false;};},[tabId,market]);
  useEffect(()=>{let live=true;const storageKey='uaeSession:'+market;const apply=(value:UaeSession|null)=>{if(live)setSession(value);};void getUaeSession(market).then(apply,()=>{});const changed=(changes:Record<string,{newValue?:unknown}>,area:string)=>{const change=changes[storageKey];if(area==='local'&&change)apply((change.newValue as UaeSession|undefined)??null);};browser.storage.onChanged.addListener(changed);return()=>{live=false;browser.storage.onChanged.removeListener(changed);};},[market]);
  const visibleProducts=page?.products.slice(0,8)??[];
  const currencies=foreignCurrencies(visibleProducts),exchangeRates=useExchangeRates(currencies);
  const sourceUrl=page?.sourceUrl??'';
  const canRecord=uaeListingMarket(sourceUrl)===market;
  const capture=(s?:UaeSession):UaePageCapture|null=>{
    if(!s)return page?.products.length?page:null;
    const products=s.products;if(!products.length)return null;
    return {market,shop:UAE_MARKETS[market].label,pageType:'listing',sourceUrl:s?.sourceUrl??page?.sourceUrl??'',title:page?.title??UAE_MARKETS[market].label,observedAt:s?.startedAt??page?.observedAt??new Date().toISOString(),products,
      warnings:s?.tasks.some(t=>t.state==='failed')?[`${s.tasks.filter(t=>t.state==='failed').length} product detail requests failed.`]:[]};
  };
  const out=(s?:UaeSession)=>{const value=capture(s);if(!value)return '';const data=format==='json'&&s?JSON.stringify({schemaVersion:1,market,shop:value.shop,collection:{startedAt:s.startedAt,stoppedAt:s.stoppedAt,active:s.active,paused:s.paused,listingEnabled:s.listingEnabled!==false,discovered:s.products.length,pending:s.tasks.filter(t=>t.state==='pending').length,completed:s.tasks.filter(t=>t.state==='done').length,failed:s.tasks.filter(t=>t.state==='failed').length,errors:s.tasks.filter(t=>t.state==='failed').map(t=>({url:t.url,error:t.error}))},products:value.products.map(p=>withCommerceQuality(p,retailFields(market))),qualityCoverage:qualityCoverage(value.products.map(p=>withCommerceQuality(p,retailFields(market))))},null,2)+'\n':render(value,format,ru);const name=collectionFilename({site:UAE_MARKETS[market].label,items:value.products.map(p=>({title:p.name,id:p.sku??p.url})),startedAt:s?.startedAt??value.observedAt},format,ru);return {data,name};};
  const download=()=>{const v=out();if(!v)return;setBusy(true);void deliverExport(v.data,v.name,format).then(r=>setStatus(deliveryLabel(r,ru)),e=>setStatus(String(e))).finally(()=>setBusy(false));};
  const downloadSession=(s=session)=>{const v=s?out(s):'';if(!v)return;setBusy(true);void deliverExport(v.data,v.name,format).then(r=>setStatus(deliveryLabel(r,ru)),e=>setStatus(String(e))).finally(()=>setBusy(false));};
  const single=page?.pageType==='product'&&page.products.length===1?page.products[0]:undefined;
  const copy=(forAi=false)=>{const v=single?(forAi?formatCompactProductForAi:formatCompactProduct)(single,{ru,fields:retailFields(market),rates:exchangeRates}):out();if(!v)return;setBusy(true);void copyTextToClipboard(typeof v==='string'?v:v.data).then(()=>setStatus(l('Скопировано','Copied')),e=>setStatus(String(e))).finally(()=>setBusy(false));};
  const command=async(type:'fas/uae-start'|'fas/uae-add'|'fas/uae-stop'|'fas/uae-pause'|'fas/uae-resume'|'fas/uae-clear'|'fas/uae-listing-mode'|'fas/uae-queue-clear',replace=false,enabled?:boolean)=>{
    if(typeof tabId!=='number')return;setBusy(true);setStatus('');
    try{const result=await browser.runtime.sendMessage({type,market,tabId,replace,enabled,sessionId:session?.id}) as {session?:UaeSession|null;error?:string}|undefined;if(!result)throw Error('Background unavailable');if(result.error){if(result.error==='RECORDING_CHANGED')throw Error(l('Запись изменилась. Откройте панель заново.','Recording changed. Reopen this panel.'));if(result.error==='CONFIRM_REPLACE')throw Error('CONFIRM_REPLACE');throw Error(result.error);}if(result.session!==undefined)setSession(result.session);if(type==='fas/uae-stop'&&result.session)downloadSession(result.session);}
    catch(e){if(String((e as Error).message??e)==='CONFIRM_REPLACE'){ask(l('Предыдущая запись будет удалена. Начать новую?','Replace the previous recording?'),()=>void command('fas/uae-start',true),l('Заменить','Replace'));}else setStatus(String((e as Error).message??e));}
    finally{setBusy(false);}
  };
  const start=()=>void command('fas/uae-start');
  const resume=()=>void command('fas/uae-resume');
  const clear=()=>ask(l('Удалить сохранённую запись и очередь?','Delete the saved recording and queue?'),()=>void command('fas/uae-clear'),l('Удалить','Delete'));
  const stats=session?{discovered:session.products.length,details:session.products.filter(p=>p.source==='product').length,pending:session.tasks.filter(t=>t.state==='pending').length,failed:session.tasks.filter(t=>t.state==='failed').length}:null;
  return <>
    {page===undefined&&<p class="muted small">{l('Чтение открытой страницы…','Reading the open page…')}</p>}
    {page&&<><h3>{page.title||visibleProducts[0]?.name}</h3><p class="muted small">{page.pageType==='product'?l('Карточка товара','Product page'):page.pageType==='listing'?l('Каталог / поиск','Catalog / search'):l('Другой раздел сайта','Other page')} · {l('товаров на странице: ','products on page: ')}{page.products.length}</p>
      {page.pageType==='product'&&visibleProducts.length===1 ? visibleProducts.map(p=>
        <div class="product-price"><strong>{priceLabel(p,ru,p.currency??'')}</strong>
          <RubleEquivalent price={p.price} currency={p.currency} table={exchangeRates} ru={ru}/></div>
      ):visibleProducts.map(p=><p class="small" key={p.url}>{p.name} · {priceLabel(p,ru,p.currency??'')}<RubleEquivalent price={p.price} currency={p.currency} table={exchangeRates} ru={ru}/></p>)}
      <ExchangeRateNote currencies={currencies} table={exchangeRates} ru={ru}/>
      {page.products.length>8&&<p class="muted small">+{page.products.length-8}</p>}
      {page.warnings.map(x=><p class="muted small">{x}</p>)}
      {page.pageType==='listing'&&<p class="muted small">{l('Снимок охватывает только карточки, уже показанные в DOM этой страницы.','This snapshot includes only product cards currently rendered in this page DOM.')}</p>}
    </>}
    {page===null&&<p class="muted small">{l('Страница пока не содержит распознанных товаров.','No recognizable products on this page yet.')}</p>}
    <div class="actions retail-actions"><button class="btn primary" disabled={!page?.products.length||busy} onClick={download}>{l('Скачать страницу','Download page')}</button><button class="btn" disabled={!page?.products.length||busy} onClick={()=>copy()}>{l('Копировать','Copy')}</button>{single&&<button class="btn" disabled={busy} onClick={()=>copy(true)}>{l('Для ИИ','For AI')}</button>}<button class="btn" disabled={busy||typeof tabId!=='number'} onClick={()=>{setBusy(true);void read().then(setPage,e=>setStatus(String(e))).finally(()=>setBusy(false));}}>{l('Обновить','Refresh')}</button></div>
    {session?.active&&<div class="row">
      <label for="retail-collect-listings">{l('Собирать из выдачи','Collect listing results')}</label>
      <span class="switch"><input id="retail-collect-listings" type="checkbox" role="switch" checked={session.listingEnabled!==false}
        disabled={busy} onChange={event=>void command('fas/uae-listing-mode',false,event.currentTarget.checked)}/><i /></span>
    </div>}
    {session?.active&&session.listingEnabled===false&&<p class="muted small" role="status">{stats?.pending?l('Сбор выключен. Очередь сохранена.','Listing capture off. Queue retained.'):l('Сбор выключен. Очередь пуста.','Listing capture off. Queue empty.')}</p>}
    {!!stats?.pending&&<button class="link small" type="button" disabled={busy} onClick={()=>ask(
      l('Отключить сбор и удалить незавершённые задания? Снимки выдачи и прочитанные карточки останутся.',
        'Turn off capture and remove pending tasks? Listing snapshots and completed details will be kept.'),
      ()=>void command('fas/uae-queue-clear'),l('Очистить','Clear'))}>{l('Очистить очередь','Clear queue')}</button>}
    {canRecord&&<><p class="muted small">{l('Режим «Собирать из выдачи»: прокручивайте каталог; найденные карточки добавляются в очередь и читаются по одной с паузой.','Collect from listing: scroll the catalog; found cards enter a queue and are read one at a time with a delay.')}</p>
      {session?.active?<div class="actions"><button class="btn primary" disabled={busy} onClick={()=>void command('fas/uae-stop')}>{l('Стоп и скачать','Stop and download')}</button><button class="btn" disabled={busy} onClick={()=>void command(session.paused?'fas/uae-resume':'fas/uae-pause')}>{session.paused?l('Продолжить / повторить','Resume / retry'):l('Пауза','Pause')}</button><button class="btn" disabled={busy||session.listingEnabled===false||session.paused} onClick={()=>void command('fas/uae-add')}>{l('Считать текущую выдачу','Add this listing')}</button></div>
        :<button class="btn primary" disabled={busy||!canRecord} onClick={start}>{l('Начать запись выдачи','Start listing capture')}</button>}
      {session&&!session.active&&(stats?.pending||stats?.failed)&&<button class="btn" disabled={busy} onClick={resume}>{l('Продолжить сохранённую запись','Resume saved capture')}</button>}
      {stats&&<div class="ozon-meta"><p class="muted small">{l('Обнаружено','Discovered')}: {stats.discovered} · {l('Карточки прочитаны','Details read')}: {stats.details} · {l('В очереди','Queued')}: {stats.pending} · {l('Ошибки','Errors')}: {stats.failed}</p>
        {session?.paused&&<p class="muted small" role="status">{l('Сбор приостановлен. Проверьте сайт/проверку безопасности и нажмите «Продолжить».','Collection paused. Check the site/security challenge, then choose Resume.')}{session.lastError?` · ${session.lastError}`:''}</p>}
        {session?.active&&stats.pending>0&&<progress style={{width:'100%'}} value={stats.details} max={Math.max(1,stats.discovered)}/>}
        {stats.failed>0&&<details><summary>{l('Не удалось прочитать','Failed details')} ({stats.failed})</summary>{session?.tasks.filter(t=>t.state==='failed').slice(0,20).map(t=><p class="muted small"><a href={t.url} target="_blank" rel="noreferrer">{t.title}</a> · {t.error}</p>)}</details>}
        <div class="actions"><button class="btn" disabled={!session?.products.length||busy} onClick={()=>downloadSession()}>{l('Скачать собранное','Download collected')}</button>{session&&!session.active&&<button class="link" disabled={busy} onClick={clear}>{l('Очистить запись','Clear recording')}</button>}</div>
      </div>}
    </>}
    {!canRecord&&session&&<div class="ozon-meta"><p class="muted small">{l('Запись каталога','Catalog capture')}: {session.products.length} · {l('в очереди','queued')}: {stats?.pending??0} · {l('ошибки','failed')}: {stats?.failed??0}</p>
      {session.paused&&<p class="muted small" role="status">{l('Запись приостановлена. Можно открыть карточку из списка ошибок, пройти проверку сайта и нажать «Продолжить».','Capture paused. Open a failed product, complete any site check, then choose Resume.')}{session.lastError?` · ${session.lastError}`:''}</p>}
      <div class="actions">{session.active&&<button class="btn primary" disabled={busy} onClick={()=>void command('fas/uae-stop')}>{l('Стоп и скачать','Stop and download')}</button>}
        {(!session.active||session.paused)&&<button class="btn" disabled={busy} onClick={resume}>{l('Продолжить / повторить','Resume / retry')}</button>}
        <button class="btn" disabled={!session.products.length||busy} onClick={()=>downloadSession()}>{l('Скачать собранное','Download collected')}</button>
      </div>
    </div>}
    {status&&<p class="small muted" role="status">{status}</p>}
  </>;
}
