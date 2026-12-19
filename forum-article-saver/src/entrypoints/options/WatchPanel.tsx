import { collectionFilename } from '../../core/collection-filename';
import { androidRuntime } from '../../core/platform-runtime';
import { PriceChart } from './PriceChart';
import {memo} from 'preact/compat';
const MemoPriceChart=memo(PriceChart);
import { latestPriceObservation } from '../../core/price-chart';
import { totalPricing,pricingText } from '../../core/price-total';
import { CustomsCalculator } from './CustomsCalculator';
import { exportPriceHistoryCsv,exportPriceHistoryJson } from '../../core/price-watch-export';
import { deliverExport,deliveryLabel,openPreparedFiles } from '../../core/export-delivery';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { AsyncState } from '../../ui/AsyncState';
import { selectWatchPage, watchInProgress, type WatchFilter } from '../../ui/watch-view';
import { browser } from 'wxt/browser';
import {listWatches,watchRepository,WATCH_CHANGE_KEY} from '../../core/watch-storage';
import { WATCH_INTERVALS, DEFAULT_WATCH_MINUTES, watchMinutes, watchOrigins, type WatchMinutes, type Watch, type PricePoint } from '../../core/price-watch';

export function WatchPanel({ru}:{ru:boolean}) {
  const ask=useConfirmDialog();
  const [items,setItems] = useState<Watch[]>([]);
  const [error,setError] = useState('');
  const [loadStatus,setLoadStatus]=useState<'loading'|'ready'|'error'>('loading');
  const retryLoad=useRef<()=>void>(()=>{});
  const [query,setQuery]=useState(''),[market,setMarket]=useState(''),[filter,setFilter]=useState<WatchFilter>('all'),[page,setPage]=useState(1);
  const [minutes,setMinutes]=useState<WatchMinutes>(DEFAULT_WATCH_MINUTES);
  const [blocks,setBlocks]=useState<Record<string,unknown>>({});
  const [busy,setBusy]=useState(false);
  const [expanded,setExpanded]=useState<ReadonlySet<string>>(new Set());
  const checkingIds=useRef(new Set<string>());
  const [checking,setChecking]=useState<ReadonlySet<string>>(new Set());
  const [now,setNow]=useState(Date.now);
  const hasItems=items.length>0;
  useEffect(()=>{
    if(!hasItems)return;
    let timer:ReturnType<typeof setInterval>|undefined;
    const update=()=>{
      clearInterval(timer);timer=undefined;
      if(document.hidden)return;
      setNow(Date.now());timer=setInterval(()=>setNow(Date.now()),5000);
    };
    document.addEventListener('visibilitychange',update);update();
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update);};
  },[hasItems]);
  const [mobile,setMobile]=useState(false);
  useEffect(()=>{void androidRuntime().then(setMobile);},[]);
  const [calculator,setCalculator]=useState<{id:string;revision:number}|null>(null);
  const calculatorRef=useRef<HTMLDetailsElement>(null);
  const l = (r:string,e:string)=>ru?r:e;
  const date = (n:number)=>!Number.isFinite(n)||n<=0?'—':new Date(n).toLocaleString(ru?'ru-RU':'en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const intervalLabel=(n:WatchMinutes)=>n===0?l('Вручную','Manual only'):n<60?n+' '+l('мин','min'):n<1440?n/60+' '+l('ч','h'):n/1440+' '+l('дн.','d');
  const money = (v:number|null, c:string|null)=>v==null?'—':v.toLocaleString(ru?'ru-RU':'en-GB')+' '+(c==='RUB'?'₽':c??'');
  useEffect(()=>{
    let revision=0,timer:ReturnType<typeof setTimeout>|undefined,active=true,running=false,full=true;
    const pending=new Set<string>();
    const sort=(watches:Watch[])=>watches.sort((a,b)=>a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
    const schedule=()=>{clearTimeout(timer);timer=setTimeout(()=>void refresh(),60);};
    async function refresh(){
      if(!active||running)return;
      running=true;const current=revision,all=full,ids=[...pending];full=false;pending.clear();
      try{
        const [watches,config,minutes]=await Promise.all([
          all?listWatches():Promise.all(ids.map(id=>watchRepository.read(id))),
          browser.storage.local.get(['priceBlock:Ozon','priceBlock:AliExpress','priceBlock:Wildberries']),watchRepository.minutes(),
        ]);
        if(!active)return;
        if(current!==revision){if(all)full=true;else ids.forEach(id=>pending.add(id));return;}
        if(all)setItems(sort(watches.filter((w):w is Watch=>!!w)));
        else if(ids.length)setItems(previous=>{
          const byId=new Map(previous.map(w=>[w.id,w]));
          ids.forEach((id,i)=>{const w=watches[i];if(w)byId.set(id,w);else byId.delete(id);});
          return sort([...byId.values()]);
        });
        setMinutes(minutes);setBlocks(config);setLoadStatus('ready');
      }catch{
        // Retry the authoritative snapshot rather than silently dropping a
        // failed delta. Keep existing rows visible, but mark them as stale.
        if(active){full=true;if(current===revision)setLoadStatus('error');}
      }
      finally{running=false;if(active&&current!==revision)schedule();}
    }
    const wake=(id?:string|null)=>{if(id===null)full=true;else if(id)pending.add(id);revision++;schedule();};
    const change=(changes:Record<string,{newValue?:unknown}>)=>{
      if(Object.hasOwn(changes,WATCH_CHANGE_KEY)){
        const value=changes[WATCH_CHANGE_KEY]?.newValue as {id?:string|null}|undefined;
        wake(typeof value?.id==='string'?value.id:null);
      }else if(Object.keys(changes).some(k=>k.startsWith('priceBlock:')))wake();
    };
    const visible=()=>{if(document.visibilityState==='visible')wake(null);};
    retryLoad.current=()=>{setLoadStatus('loading');wake(null);};
    void refresh();
    browser.storage.local.onChanged.addListener(change);document.addEventListener('visibilitychange',visible);
    return ()=>{active=false;++revision;retryLoad.current=()=>{};clearTimeout(timer);browser.storage.local.onChanged.removeListener(change);document.removeEventListener('visibilitychange',visible);};
  },[]);
  async function action(w:Watch, name:'remove'|'notify') {
    try {
      if (name==='notify' && !w.notify && !await browser.permissions.request({permissions:['notifications']}))
        throw Error(l('Разрешите уведомления в браузере','Allow browser notifications'));
      const r=await browser.runtime.sendMessage({type:'price-watch',action:name,id:w.id,enabled:!w.notify});
      if (!r?.ok) throw Error(r?.error||'Storage error');
      setError('');
    } catch(e) {setError(String(e));}
  }
  async function checkNow(w:Watch){
    if(checkingIds.current.has(w.id))return;
    checkingIds.current.add(w.id);setChecking(new Set(checkingIds.current));setError('');
    try{
      // Explicit gesture; also repairs missing canonical alias permission on existing watches.
      if(!await browser.permissions.request({origins:watchOrigins(w.url)}))throw Error(l('Разрешите доступ к площадке','Allow marketplace access'));
      if(mobile){await browser.tabs.create({url:w.url,active:true});return;}
      const response=await browser.runtime.sendMessage({type:'price-watch',action:'check-now',id:w.id});
      if(!response?.ok)throw Error(response?.error==='Error: CHECK_TOO_SOON'?l('Проверка уже выполнена недавно','Checked just recently'):response?.error||'Storage error');
    }catch(e){setError(String(e));}finally{checkingIds.current.delete(w.id);setChecking(new Set(checkingIds.current));}
  }
  async function changeInterval(value:WatchMinutes|null,id?:string){
    setBusy(true);
    try{
      const response=await browser.runtime.sendMessage({type:'price-watch',action:id?'item-interval':'default-interval',id,minutes:value});
      if(!response?.ok)throw Error(response?.error||'Storage error');
      setError('');
    }catch(e){setError(String(e));}
    finally{setBusy(false);}
  }
  function exportHistory(format:'json'|'csv',selected:Watch[]){
    const name=collectionFilename({site:ru?'История цен':'Price history',items:selected.map(w=>({id:w.id,title:w.title})),startedAt:new Date().toISOString()},format,ru);
    const data=format==='json'?exportPriceHistoryJson(selected,minutes):exportPriceHistoryCsv(selected);
    void deliverExport(new Blob([data],{type:format==='json'?'application/json;charset=utf-8':'text/csv;charset=utf-8'}),name,'txt')
      .then(result=>{if(result.inboxId)void openPreparedFiles();},e=>setError(String(e)));
  }
  function openCalculator(id:string){
    setCalculator(prev=>({id,revision:(prev?.revision??0)+1}));
    const details=calculatorRef.current;
    if(details){details.open=true;requestAnimationFrame(()=>details.scrollIntoView({block:'start'}));}
  }
  const hasHistory=items.some(w=>w.points.length>0);
  const stale=loadStatus!=='ready';
  const markets=useMemo(()=>[...new Set(items.map(w=>w.market))].sort(),[items]);
  const activeMarket=markets.includes(market)?market:'';
  const model=useMemo(()=>selectWatchPage(items,{query,market:activeMarket,filter,page,now,minutes,checking}),[items,query,activeMarket,filter,page,now,minutes,checking]);
  const resetFilters=()=>{setQuery('');setMarket('');setFilter('all');setPage(1);};
  // Clamp after a deletion or a changing status filter. Navigation never
  // changes the authoritative list or the scope of the full history export.
  useEffect(()=>{if(page!==model.page)setPage(model.page);},[page,model.page]);
  return <section id="monitor"><h2>{l('Мониторинг цен','Price watch')}</h2>
    {loadStatus==='loading'&&<AsyncState kind="loading">{l('Загрузка мониторинга…','Loading price watch…')}</AsyncState>}
    {loadStatus==='error'&&<AsyncState kind="error" action={()=>retryLoad.current()} actionLabel={l('Повторить','Retry')}>{items.length?l('Не удалось обновить мониторинг. Показаны сохранённые в памяти данные.','Could not refresh price watch. Showing cached data.'):l('Не удалось загрузить мониторинг.','Could not load price watch.')}</AsyncState>}
    <div class="watch-toolbar">
      <div class="watch-frequency"><label for="watch-default-interval">{l('Интервал по умолчанию','Default interval')}</label>
        <select id="watch-default-interval" class="field" disabled={busy||stale} value={String(minutes)} onChange={e=>void changeInterval(Number(e.currentTarget.value) as WatchMinutes)}>
          {WATCH_INTERVALS.map(n=><option key={n} value={String(n)}>{intervalLabel(n)}</option>)}
        </select></div>
      <div class="watch-export-all">
        <span class="muted small">{l('Вся история','All history')}</span>
        <button class="btn sm" disabled={stale||!hasHistory} onClick={()=>exportHistory('csv',items)}>CSV</button>
        <button class="btn sm" disabled={stale||!hasHistory} onClick={()=>exportHistory('json',items)}>JSON</button>
      </div>
    </div>
    {(hasItems||loadStatus==='ready')&&<p class="muted small">{items.length ? (mobile?l('Android: замер из открытой карточки. Последние 180 замеров на товар.','Android: reads an open product card. Last 180 observations per product.'):l('Автопроверки в фоновых вкладках при работающем браузере. Последние 180 замеров на товар.','Automatic checks in background tabs while the browser is running. Last 180 observations per product.'))
      : l('Откройте карточку Ozon, AliExpress.ru или Wildberries и нажмите «Следить за ценой» в расширении.','Open an Ozon, AliExpress.ru or Wildberries product and choose Track price in the extension.')}</p>}
    {error && <p class="err small" role="alert">{error}</p>}
    {hasItems&&<>
      <div class="watch-filters">
        <input class="field" type="search" aria-label={l('Поиск товаров','Search products')} placeholder={l('Название или ID товара','Product title or ID')} value={query} onInput={e=>{setQuery(e.currentTarget.value);setPage(1);}}/>
        <select class="field" aria-label={l('Площадка','Marketplace')} value={activeMarket} onChange={e=>{setMarket(e.currentTarget.value);setPage(1);}}>
          <option value="">{l('Все площадки','All marketplaces')}</option>
          {markets.map(m=><option key={m} value={m}>{m}</option>)}
        </select>
        <select class="field" aria-label={l('Состояние проверок','Check status')} value={filter} onChange={e=>{setFilter(e.currentTarget.value as WatchFilter);setPage(1);}}>
          <option value="all">{l('Все состояния','All statuses')}</option>
          <option value="checking">{l('Проверяются','Checking')}</option>
          <option value="errors">{l('С ошибками','With errors')}</option>
          <option value="manual">{l('Только вручную','Manual only')}</option>
        </select>
      </div>
      <div class="watch-list-nav">
        <span class="muted small" role="status">{model.total} / {items.length}</span>
        {model.pages>1&&<div class="watch-pager" aria-label={l('Страницы товаров','Product pages')}>
          <button type="button" class="btn sm" disabled={model.page===1} onClick={()=>setPage(model.page-1)}>{l('Назад','Previous')}</button>
          <span class="small">{model.page} / {model.pages}</span>
          <button type="button" class="btn sm" disabled={model.page===model.pages} onClick={()=>setPage(model.page+1)}>{l('Далее','Next')}</button>
        </div>}
      </div>
      {!model.total&&<AsyncState kind="empty" action={resetFilters} actionLabel={l('Сбросить фильтры','Reset filters')}>{l('Ничего не найдено','No matches')}</AsyncState>}
    </>}
    {model.rows.map(w=>{
      const p=latestPriceObservation(w.points);
      const inProgress=watchInProgress(w,now);
      const interval=watchMinutes(w,minutes);
      const blocked=Number(blocks['priceBlock:'+w.market])||0;
      const next=Math.max(w.next,blocked);
      const total=p?pricingText(totalPricing(p),ru):null;
      const offers=(s:PricePoint)=>[
        s.customs?.estimate? (s.customs.scope==='unknown'?l('При ввозе ','If imported '):l('Расчёт ','Estimate '))+
          (s.customs.estimate.lowerBound?l('от ','from '):'≈ ')+money(s.customs.estimate.amountRub,'RUB'):'',
        s.customs?.weight?l('Вес ','Weight ')+s.customs.weight.kg+' '+l('кг','kg')+' ('+(s.customs.weight.kind==='gross'?l('брутто','gross'):l('товар','product'))+')':'',
        s.customs?.rate?l('ЦБ ','CBR ')+money(s.customs.rate.rubPerEur,'RUB')+'/€ · '+s.customs.rate.effectiveDate+(s.customs.rate.provider?' (JSON)':''):'',
        s.price!=null?l('Обычная цена ','Regular price ')+money(s.price,s.currency):'',
        s.original!=null?l('До скидки ','Original ')+money(s.original,s.currency):'',
        s.discount!=null?'−'+s.discount+'%':'',s.card!=null?l('По карте ','Card ')+money(s.card,s.currency):'',
        s.coupon!=null?l('С купоном ','With coupon ')+money(s.coupon,s.currency):'',
        s.wallet!=null?l('WB Кошелёк ','WB Wallet ')+money(s.wallet,s.currency):'',s.selectedOption??'',s.delivery?l('Доставка ','Delivery ')+s.delivery:'',s.warehouse??'',...(s.terms??[]),
        s.offer?l('Анонс: ','Upcoming: ')+s.offer:''] .filter(Boolean).filter((value,i,all)=>all.indexOf(value)===i).join(' · ');
      return <article class="watch-item" key={w.id}><div class="watch-top"><div><span class="faint">{w.market} · {w.id.split(':').slice(1).join(' / ')}</span>
        <h3><a href={w.url} target="_blank" rel="noreferrer">{w.title}</a></h3></div>
        <div class="watch-price-block"><strong class="watch-price">{total?.amount??'—'}</strong>
          {total&&<p class="muted small">{total.label} · {total.payment}</p>}</div></div>
        {p && <><details class="watch-price-details"><summary>{l("Цены и условия","Prices and terms")}</summary><p class="muted small">{offers(p)}</p></details><MemoPriceChart points={w.points} ru={ru}/></>}
        <p class="faint small">{l('Цена обновлена ','Price updated ')}{p?date(p.at):'—'}{' · '}{l('Последняя попытка ','Last attempt ')}{date(w.checked)}{' · '}
          {inProgress?<span class="watch-progress">{l('Проверяется…','Checking…')}</span>:interval===0?l('Автопроверки выключены','Automatic checks off'):blocked>now?l('Пауза площадки до ','Marketplace cooldown until ')+date(blocked):
            next>now?l('Следующая проверка около ','Next check around ')+date(next):l('Ожидает проверки','Check queued')}</p>
        {w.error && <p class="watch-error small" role="status">{l('Последняя автопроверка не обновила цену','Last automatic check did not update the price')} · {w.error==='VERIFICATION'?l('Площадка запросила проверку. Цену можно сохранить из открытой карточки.','The site requested verification. Save the displayed price from the product tab.'):w.error==='OPEN_CARD_REQUIRED'?l('Android: откройте карточку товара и сохраните цену из вкладки.','Android: open the product and save its displayed price.'):w.error==='TIMEOUT'?l('Истекло время загрузки карточки','Product load timed out'):w.error==='PRICE_UNSTABLE'?l('Цена менялась при загрузке, замер не записан','Price did not settle during loading'):w.error==='NO_PRICE'?l('Нет цены в карточке','No product price'):w.error==='PERMISSION'?l('Нет доступа к сайту. Нажмите «Проверить сейчас».','Site permission missing. Click Check now.'):w.error==='SKU_MISMATCH'||w.error==='SKU_UNVERIFIED'?l('Не подтверждён выбранный вариант товара','Selected variant not verified'):w.error==='TAB_UNAVAILABLE'||w.error==='MESSAGING'?l('Браузер не загрузил карточку','Browser did not load the product'):w.error==='IDENTITY_MISMATCH'||w.error==='REDIRECTED'?l('Сайт открыл другую страницу','Site opened another page'):/NetworkError|Failed to fetch|NETWORK_ERROR/i.test(w.error)?l('Сетевая ошибка предыдущей проверки. Повторите проверку.','Previous network error. Check again.'):w.error}</p>}
        <div class="watch-actions"><button class="btn sm" disabled={stale||checking.has(w.id)||inProgress||!mobile&&blocked>now} onClick={()=>void checkNow(w)}>{checking.has(w.id)||inProgress?l('Проверка…','Checking…'):mobile?l('Открыть карточку','Open product'):l('Проверить сейчас','Check now')}</button><label><input type="checkbox" checked={w.notify} disabled={stale} onChange={()=>void action(w,'notify')}/> {l('Уведомлять о снижении','Notify on price drops')}</label>
        <div class="watch-frequency"><label for={'interval-'+w.id}>{l('Интервал','Interval')}</label>
          <select class="field" id={'interval-'+w.id} disabled={busy||stale} value={w.intervalMinutes==null?'default':String(w.intervalMinutes)}
            onChange={e=>void changeInterval(e.currentTarget.value==='default'?null:Number(e.currentTarget.value) as WatchMinutes,w.id)}>
            <option value="default">{l('Общий','Default')} · {intervalLabel(minutes)}</option>
            {WATCH_INTERVALS.map(n=><option key={n} value={String(n)}>{intervalLabel(n)}</option>)}
          </select></div>
        <button class="link" disabled={stale} onClick={()=>openCalculator(w.id)}>{l('Рассчитать пошлину','Calculate customs')}</button>
        <button class="link" disabled={stale} onClick={()=>ask(l('Удалить товар и его историю цен?','Delete this item and its price history?'),()=>void action(w,'remove'))}>{l('Удалить','Remove')}</button></div>
        <details open={expanded.has(w.id)} onToggle={e=>{const open=e.currentTarget.open;setExpanded(previous=>{if(previous.has(w.id)===open)return previous;const next=new Set(previous);if(open)next.add(w.id);else next.delete(w.id);return next;});}}><summary>{l('История замеров','Price history')} ({w.points.length})</summary>
          <div class="watch-history-export"><span class="muted small">{l('Экспорт истории товара','Export product history')}</span>
            <button class="btn sm" disabled={stale||!w.points.length} onClick={()=>exportHistory('csv',[w])}>CSV</button>
            <button class="btn sm" disabled={stale||!w.points.length} onClick={()=>exportHistory('json',[w])}>JSON</button>
          </div>{expanded.has(w.id)&&<ul class="hist-list">
        {w.points.slice().sort((a,b)=>b.at-a.at).map((s,i)=><li key={s.at+':'+s.source+':'+i}>{date(s.at)} · {s.source==='page'?l('Вкладка','Tab'):s.source==='browser'?l('Браузер','Browser'):l('Фоновая проверка','Background check')} · <b>{pricingText(totalPricing(s),ru).amount}</b><div class="small">{pricingText(totalPricing(s),ru).label} · {pricingText(totalPricing(s),ru).payment}</div><div class="muted small">{offers(s)}</div></li>)}</ul>}</details>
      </article>;
    })}
    <details id="customs" ref={calculatorRef} class="customs-tools" onToggle={e=>{if(e.currentTarget.open)setCalculator(prev=>prev??{id:'',revision:0});}}>
      <summary>{l('Калькулятор таможни','Customs calculator')}</summary>
      {calculator&&<CustomsCalculator key={calculator.revision} initialId={calculator.id} ru={ru}/>}
    </details>
  </section>;
}
