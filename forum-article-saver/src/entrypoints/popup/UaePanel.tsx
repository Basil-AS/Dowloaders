import {CommerceCardActions} from '../../ui/CommerceCardActions';
import {subscribeRecording} from '../../ui/recording-subscription';
import { useEffect,useMemo,useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { readUaeTab } from '../../core/pipeline';
import { UAE_MARKETS,uaeListingMarket,type UaeMarketId,type UaePageCapture } from '../../core/uae-marketplaces';
import { getUaeSession } from '../../core/uae-session';
import type { UaeCaptureMode,UaeSession } from '../../core/uae-session-model';
import {useMarketDownload} from '../../ui/use-market-download';
import { priceLabel,renderRetailExport,prepareRetailExport } from '../../core/retail-export';
import { copyTextToClipboard } from '../../core/clipboard';
import { formatCompactProduct, formatCompactProductForAi } from '../../core/compact-product';
import type { Lang } from '../../core/types';
import {retailFields} from '../../core/retail-json-export';
import {foreignCurrencies,useExchangeRates,RubleEquivalent,ExchangeRateNote} from '../../ui/CurrencyPreview';
import {RetailFormatControl} from '../../ui/RetailFormatControl';
import {CollectionRecordingStrip} from '../../ui/CollectionRecordingStrip';

export function UaePanel({market,tabId,lang,format,onFormat}:{market:UaeMarketId;tabId:number|null|undefined;lang:Lang;format:'md'|'txt'|'json'|'toon';onFormat:(format:'md'|'txt'|'json'|'toon')=>void}){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  const ask=useConfirmDialog();
  const [page,setPage]=useState<UaePageCapture|null|undefined>(undefined),[session,setSession]=useState<UaeSession|null>(null),[working,setBusy]=useState(false),[status,setStatus]=useState('');
  const {exporting,downloadRecording,downloadPage}=useMarketDownload(market,format,ru,setStatus);
  const busy=working||exporting;
  const [listingIntent,setListingIntent]=useState<boolean|undefined>(undefined);
  const read=async()=>{
    if(typeof tabId!=='number')return null;
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const p=await Promise.race([
        readUaeTab(tabId),
        new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error(l('Страница не ответила за 8 с. Обновите вкладку и повторите.','Page did not respond within 8s. Reload the tab and retry.'))),8000);}),
      ]);
      if(!p)throw Error(l('Не удалось прочитать страницу','Could not read this page'));
      return p;
    }finally{clearTimeout(timer);}
  };
  useEffect(()=>{let live=true;setPage(undefined);setStatus('');void read().then(p=>{if(live)setPage(p);},e=>{if(live){setPage(null);setStatus(String(e?.message??e));}});return()=>{live=false;};},[tabId,market]);
  useEffect(()=>{setSession(null);return subscribeRecording('uaeSession:'+market,()=>getUaeSession(market),setSession,()=>setStatus(l('Не удалось прочитать запись','Could not read recording')));},[market]);
  const previewProducts=page?.products.slice(0,2)??[];
  const extraProducts=page?.products.slice(2,15)??[];
  const currencies=useMemo(()=>[...new Set([...foreignCurrencies(page?.products??[]),...foreignCurrencies(session?.products??[])])],[page?.products,session?.products]);
  const exchangeRates=useExchangeRates(currencies);
  const sourceUrl=page?.sourceUrl??'';
  const canRecord=uaeListingMarket(sourceUrl)===market;
  const manualCard=market==='lavka'&&page?.pageType==='product'&&page.products.length===1;
  const capture=():UaePageCapture|null=>page?.products.length?page:null;
  const download=()=>{const value=capture();if(value)void downloadPage(()=>prepareRetailExport(value,format,ru,undefined,exchangeRates));};
  const downloadSession=(s=session)=>s?downloadRecording(s.id,exchangeRates):Promise.resolve();
  const single=page?.pageType==='product'&&page.products.length===1?page.products[0]:undefined;
  const copy=(forAi=false)=>{
    const value=capture();if(!value)return;
    const text=single?(forAi?formatCompactProductForAi:formatCompactProduct)(single,{ru,fields:retailFields(market),rates:exchangeRates}):renderRetailExport(value,format,ru,exchangeRates);
    setBusy(true);void copyTextToClipboard(text).then(()=>setStatus(l('Скопировано','Copied')),e=>setStatus(String(e))).finally(()=>setBusy(false));
  };
  const command=async(type:'fas/uae-start'|'fas/uae-add'|'fas/uae-stop'|'fas/uae-pause'|'fas/uae-resume'|'fas/uae-clear'|'fas/uae-listing-mode'|'fas/uae-queue-clear',replace=false,enabled?:boolean,mode?:UaeCaptureMode)=>{
    if(typeof tabId!=='number')return;
    if(type==='fas/uae-listing-mode')setListingIntent(enabled);
    setBusy(true);setStatus('');
    try{const result=await browser.runtime.sendMessage({type,market,tabId,replace,enabled,mode,sessionId:session?.id}) as {session?:UaeSession|null;error?:string}|undefined;if(!result)throw Error('Background unavailable');if(result.error){if(result.error==='RECORDING_CHANGED')throw Error(l('Запись изменилась. Откройте панель заново.','Recording changed. Reopen this panel.'));if(result.error==='CONFIRM_REPLACE')throw Error('CONFIRM_REPLACE');throw Error(result.error);}if(result.session!==undefined)setSession(result.session);if(type==='fas/uae-stop'&&result.session)await downloadSession(result.session);}
    catch(e){if(String((e as Error).message??e)==='CONFIRM_REPLACE'){ask(l('Предыдущая запись будет удалена. Начать новую?','Replace the previous recording?'),()=>void command('fas/uae-start',true,enabled,mode),l('Заменить','Replace'));}else setStatus(String((e as Error).message??e));}
    finally{setBusy(false);if(type==='fas/uae-listing-mode')setListingIntent(undefined);}
  };
  const start=()=>void command('fas/uae-start');
  const startManual=()=>void command('fas/uae-start',false,undefined,'manual');
  const resume=()=>void command('fas/uae-resume');
  const clear=()=>ask(l('Удалить сохранённую запись и очередь?','Delete the saved recording and queue?'),()=>void command('fas/uae-clear'),l('Удалить','Delete'));
  const stats=useMemo(()=>session?{discovered:session.products.length,details:session.products.filter(p=>p.source==='product').length,pending:session.tasks.filter(t=>t.state==='pending').length,failed:session.tasks.filter(t=>t.state==='failed').length}:null,[session]);
  return <>
    {page===undefined&&<div class="page-state-bar" data-state="checking"><i class="state-dot" aria-hidden="true"/><span>{l('Проверка страницы…','Checking page…')}</span></div>}
    {page===null&&<div class="page-state-bar" data-state="empty"><i class="state-dot" aria-hidden="true"/><span>{l('Товары не найдены','No products detected')}</span></div>}
    {page&&page.pageType!=='product'&&<div class="page-state-bar" data-state="ready"><i class="state-dot" aria-hidden="true"/><span>{page.pageType==='listing'?l('Каталог / поиск','Catalog / search'):l('Раздел сайта','Site page')} · {page.products.length} {l('тов.','items')}</span></div>}
    {page&&single&&<div class="product-price" role="group" aria-label={single.name} title={single.name}><strong>{priceLabel(single,ru,single.currency??'')}</strong>
      <RubleEquivalent price={single.price} currency={single.currency} table={exchangeRates} ru={ru}/></div>}
    {session?.active&&<CollectionRecordingStrip lang={lang} items={session.products.length} queued={stats?.pending??0} paused={!!session.paused} busy={busy}
      onToggle={()=>void command(session.paused?'fas/uae-resume':'fas/uae-pause')} onStop={()=>void command('fas/uae-stop')}/>}
    {manualCard&&!session?.active&&<div class="actions"><button class="btn primary" disabled={busy} onClick={startManual}>{l('Запись по карточкам','Record visited cards')}</button></div>}
    {canRecord&&<>
      {session?.active?(session.mode!=='manual'&&<div class="actions"><button class="btn" disabled={busy||session.listingEnabled===false||session.paused} onClick={()=>void command('fas/uae-add')}>{l('Считать текущую выдачу','Add this listing')}</button></div>)
        :<button class="btn primary" disabled={busy||!canRecord} onClick={start}>{l('Начать запись выдачи','Start listing capture')}</button>}
      {session&&!session.active&&(stats?.pending||stats?.failed)&&<button class="btn" disabled={busy} onClick={resume}>{l('Продолжить сохранённую запись','Resume saved capture')}</button>}
    </>}
    {page&&<RetailFormatControl market={market} lang={lang} value={format} onChange={onFormat}/>}
    <CommerceCardActions ru={ru} busy={busy} disabled={!page?.products.length} page={page?.pageType!=='product'} layout={single?'compact':'default'} download={single?undefined:download} copy={()=>copy()} ai={single?()=>copy(true):undefined} refresh={typeof tabId==='number'?()=>{setBusy(true);void read().then(setPage,e=>setStatus(String(e))).finally(()=>setBusy(false));}:undefined}/>
    {market==='lavka'&&session?.active&&session.mode==='manual'&&<p class="muted small" role="status">{l('Ручная запись: открывайте карточки в этой вкладке.','Manual capture: open product cards in this tab.')}</p>}
    {session?.active&&<div class="row">
      <label for="retail-collect-listings">{l('Собирать из выдачи','Collect listing')}</label>
      <span class="switch"><input id="retail-collect-listings" type="checkbox" role="switch" checked={listingIntent??session.listingEnabled!==false}
        disabled={busy} onChange={event=>void command('fas/uae-listing-mode',false,event.currentTarget.checked)}/><i /></span>
    </div>}
    {session?.active&&session.listingEnabled===false&&<p class="muted small" role="status">{stats?.pending?l('Сбор выключен · очередь сохранена','Capture off · queue retained'):l('Сбор выключен','Capture off')}</p>}
    {!!stats?.pending&&<button class="link small" type="button" disabled={busy} onClick={()=>ask(
      l('Очистить очередь? Сохранённые карточки останутся.',
        'Remove pending tasks? Saved details will stay.'),
      ()=>void command('fas/uae-queue-clear'),l('Очистить','Clear'))}>{l('Очистить очередь','Clear queue')}</button>}
    {canRecord&&stats&&<div class="ozon-meta"><p class="muted small">{l('Обнаружено','Discovered')}: {stats.discovered} · {l('Карточки прочитаны','Details read')}: {stats.details} · {l('В очереди','Queued')}: {stats.pending} · {l('Ошибки','Errors')}: {stats.failed}</p>
      {session?.paused&&<p class="muted small" role="status">{l('Сбор приостановлен. Проверьте сайт/проверку безопасности и нажмите «Продолжить».','Collection paused. Check the site/security challenge, then choose Resume.')}{session.lastError?` · ${session.lastError}`:''}</p>}
      {session?.active&&stats.pending>0&&<progress style={{width:'100%'}} value={stats.details} max={Math.max(1,stats.discovered)}/>}
      {stats.failed>0&&<details><summary>{l('Не удалось прочитать','Failed details')} ({stats.failed})</summary>{session?.tasks.filter(t=>t.state==='failed').slice(0,20).map(t=><p class="muted small"><a href={t.url} target="_blank" rel="noreferrer">{t.title}</a> · {t.error}</p>)}</details>}
      <div class="actions"><button class="btn" disabled={!session?.products.length||busy} onClick={()=>downloadSession()}>{l('Скачать собранное','Download collected')}</button>{session&&!session.active&&<button class="link" disabled={busy} onClick={clear}>{l('Очистить запись','Clear recording')}</button>}</div>
    </div>}
    {!canRecord&&session&&!session.active&&<div class="ozon-meta"><p class="muted small">{l('Запись каталога','Catalog capture')}: {session.products.length} · {l('в очереди','queued')}: {stats?.pending??0} · {l('ошибки','failed')}: {stats?.failed??0}</p>
      {session.paused&&<p class="muted small" role="status">{l('Запись приостановлена. Можно открыть карточку из списка ошибок, пройти проверку сайта и нажать «Продолжить».','Capture paused. Open a failed product, complete any site check, then choose Resume.')}{session.lastError?` · ${session.lastError}`:''}</p>}
      <div class="actions">{session.active&&<button class="btn primary" disabled={busy} onClick={()=>void command('fas/uae-stop')}>{l('Стоп и скачать','Stop and download')}</button>}
        {(!session.active||session.paused)&&<button class="btn" disabled={busy} onClick={resume}>{l('Продолжить / повторить','Resume / retry')}</button>}
        <button class="btn" disabled={!session.products.length||busy} onClick={()=>downloadSession()}>{l('Скачать собранное','Download collected')}</button>
      </div>
    </div>}
    {page&&!single&&previewProducts.length>0&&<div class="product-list" aria-label={l('Товары на странице','Products on page')}>
      {previewProducts.map(p=><div class="product-row" key={p.url}>
        <span class="product-name" title={p.name}>{p.name}</span>
        <span class="product-value">{priceLabel(p,ru,p.currency??'')}<RubleEquivalent price={p.price} currency={p.currency} table={exchangeRates} ru={ru}/></span>
      </div>)}
      {page.products.length>2&&<details class="product-list-more">
        <summary>{l(`Ещё ${page.products.length-2} тов.`,`+${page.products.length-2} more`)}</summary>
        {extraProducts.map(p=><div class="product-row" key={p.url}>
          <span class="product-name" title={p.name}>{p.name}</span>
          <span class="product-value">{priceLabel(p,ru,p.currency??'')}<RubleEquivalent price={p.price} currency={p.currency} table={exchangeRates} ru={ru}/></span>
        </div>)}
      </details>}
    </div>}
    {page&&<ExchangeRateNote currencies={currencies} table={exchangeRates} ru={ru}/>}
    {page?.warnings.map(x=><p class="muted small">{x}</p>)}
    {status&&<p class="small muted" role="status">{status}</p>}
  </>;
}
