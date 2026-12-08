import { CustomsCalculator } from './CustomsCalculator';
import { exportPriceHistoryCsv,exportPriceHistoryJson } from '../../core/price-watch-export';
import { deliverExport,deliveryLabel,openPreparedFiles } from '../../core/export-delivery';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { listWatches } from '../../core/watch-storage';
import { WATCH_PREFIX, WATCH_INTERVAL_KEY, WATCH_INTERVALS, DEFAULT_WATCH_MINUTES, defaultWatchMinutes, watchMinutes, type WatchMinutes, type Watch, type PricePoint } from '../../core/price-watch';

function Trend({points,label}:{points:PricePoint[];label:string}) {
  const latest=points.at(-1);
  const valid = points.filter(p=>p.price!=null && p.currency===latest?.currency && p.source===latest?.source && p.variantId===latest?.variantId && p.selectedOption===latest?.selectedOption);
  if (valid.length<2) return null;
  const min = Math.min(...valid.map(p=>p.price!)), max = Math.max(...valid.map(p=>p.price!));
  const first = valid[0]!.at, span = valid.at(-1)!.at-first;
  const xy = valid.map(p=>[4+292*(p.at-first)/(span||1), max===min?32:60-54*(p.price!-min)/(max-min)]);
  return <svg class="watch-trend" role="img" aria-label={label} viewBox="0 0 300 66">
    <path d="M4 60H296" fill="none" stroke="var(--line)"/>
    <polyline points={xy.map(pair=>pair.join(',')).join(' ')} fill="none" stroke="currentColor" stroke-width="2.5"/>
  </svg>;
}

export function WatchPanel({ru}:{ru:boolean}) {
  const ask=useConfirmDialog();
  const [items,setItems] = useState<Watch[]>([]);
  const [error,setError] = useState('');
  const [minutes,setMinutes]=useState<WatchMinutes>(DEFAULT_WATCH_MINUTES);
  const [blocks,setBlocks]=useState<Record<string,unknown>>({});
  const [busy,setBusy]=useState(false);
  const [calculator,setCalculator]=useState<{id:string;revision:number}|null>(null);
  const calculatorRef=useRef<HTMLDetailsElement>(null);
  const l = (r:string,e:string)=>ru?r:e;
  const date = (n:number)=>new Date(n).toLocaleString(ru?'ru-RU':'en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const intervalLabel=(n:WatchMinutes)=>n===0?l('Вручную','Manual only'):n<60?n+' '+l('мин','min'):n<1440?n/60+' '+l('ч','h'):n/1440+' '+l('дн.','d');
  const money = (v:number|null, c:string|null)=>v==null?'—':v.toLocaleString(ru?'ru-RU':'en-GB')+' '+(c==='RUB'?'₽':c??'');
  useEffect(()=>{
    let revision=0;
    async function refresh() {
      const current=++revision;
      try{
        const [watches,config]=await Promise.all([listWatches(),browser.storage.local.get([WATCH_INTERVAL_KEY,'priceBlock:Ozon','priceBlock:AliExpress','priceBlock:Wildberries'])]);
        if(current!==revision)return;
        setItems(watches.sort((a,b)=>a.title.localeCompare(b.title)));
        setMinutes(defaultWatchMinutes(config[WATCH_INTERVAL_KEY]));
        setBlocks(config);
      }catch{if(current===revision)setError(l('Не удалось загрузить мониторинг','Could not load price watch'));}
    }
    const change=(changes:Record<string,unknown>)=>{if(Object.keys(changes).some(k=>k.startsWith(WATCH_PREFIX)||k===WATCH_INTERVAL_KEY||k.startsWith('priceBlock:'))) void refresh();};
    void refresh();
    browser.storage.local.onChanged.addListener(change);
    return ()=>{++revision;browser.storage.local.onChanged.removeListener(change);};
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
    const suffix=selected.length===1?'-'+selected[0]!.id.replace(/[^\w-]/g,'-'):'';
    const name='price-history'+suffix+'-'+new Date().toISOString().slice(0,10)+'.'+format;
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
  return <section id="monitor"><h2>{l('Мониторинг цен','Price watch')}</h2>
    <div class="watch-toolbar">
      <div class="watch-frequency"><label for="watch-default-interval">{l('Интервал по умолчанию','Default interval')}</label>
        <select id="watch-default-interval" class="field" disabled={busy} value={String(minutes)} onChange={e=>void changeInterval(Number(e.currentTarget.value) as WatchMinutes)}>
          {WATCH_INTERVALS.map(n=><option key={n} value={String(n)}>{intervalLabel(n)}</option>)}
        </select></div>
      <div class="watch-export-all">
        <span class="muted small">{l('Вся история','All history')}</span>
        <button class="btn sm" disabled={!hasHistory} onClick={()=>exportHistory('csv',items)}>CSV</button>
        <button class="btn sm" disabled={!hasHistory} onClick={()=>exportHistory('json',items)}>JSON</button>
      </div>
    </div>
    <p class="muted small">{items.length ? l('Автопроверки при работающем браузере. Последние 180 замеров на товар.','Automatic checks while the browser is running. Last 180 observations per product.')
      : l('Откройте карточку Ozon, AliExpress.ru или Wildberries и нажмите «Следить за ценой» в расширении.','Open an Ozon, AliExpress.ru or Wildberries product and choose Track price in the extension.')}</p>
    {error && <p role="alert">{error}</p>}
    {items.map(w=>{
      const p=w.points.at(-1);
      const interval=watchMinutes(w,minutes);
      const blocked=Number(blocks['priceBlock:'+w.market])||0;
      const next=Math.max(w.next,blocked);
      const comparable=w.points.filter(x=>x.currency===p?.currency && x.source===p?.source && x.variantId===p?.variantId && x.selectedOption===p?.selectedOption && x.price!=null);
      const offers=(s:PricePoint)=>[s.dutyRub!=null?l('Пошлина площадки ','Marketplace duty ')+(s.dutyApproximate?'≈ ':'')+money(s.dutyRub,'RUB'):'',
        s.customs?.estimate? (s.customs.scope==='unknown'?l('При ввозе ','If imported '):l('Расчёт ','Estimate '))+
          (s.customs.estimate.lowerBound?l('от ','from '):'≈ ')+money(s.customs.estimate.amountRub,'RUB'):'',
        s.customs?.weight?l('Вес ','Weight ')+s.customs.weight.kg+' '+l('кг','kg')+' ('+(s.customs.weight.kind==='gross'?l('брутто','gross'):l('товар','product'))+')':'',
        s.customs?.rate?l('ЦБ ','CBR ')+money(s.customs.rate.rubPerEur,'RUB')+'/€ · '+s.customs.rate.effectiveDate+(s.customs.rate.provider?' (JSON)':''):'',
        s.currency==='RUB'&&s.price!=null&&s.dutyRub!=null?l('Цена + пошлина площадки ','Price + marketplace duty ')+money(s.price+s.dutyRub,'RUB'):'',
        s.original!=null?l('До скидки ','Original ')+money(s.original,s.currency):'',
        s.discount!=null?'−'+s.discount+'%':'',s.card!=null?l('По карте ','Card ')+money(s.card,s.currency):'',
        s.coupon!=null?l('С купоном ','With coupon ')+money(s.coupon,s.currency):'',
        s.wallet!=null?l('WB Кошелёк ','WB Wallet ')+money(s.wallet,s.currency):'',s.selectedOption??'',s.delivery?l('Доставка ','Delivery ')+s.delivery:'',s.warehouse??'',...s.terms,
        s.offer?l('Анонс: ','Upcoming: ')+s.offer:''].filter(Boolean).join(' · ');
      return <article class="watch-item" key={w.id}><div class="watch-top"><div><span class="faint">{w.market} · {w.id.split(':').slice(1).join(' / ')}</span>
        <h3><a href={w.url} target="_blank" rel="noreferrer">{w.title}</a></h3></div>
        <strong class="watch-price">{p?money(p.price,p.currency):'—'}</strong></div>
        {p && <><p class="muted">{offers(p)}</p><Trend points={w.points} label={l('График обычной цены из одного источника','Regular price history from one source')}/></>}
        {comparable.length>1 && <p class="small">{date(comparable[0]!.at)} — {date(comparable.at(-1)!.at)} · {l('Минимум ','Low ')}{money(Math.min(...comparable.map(x=>x.price!)),p!.currency)}</p>}
        <p class="faint small">{l('Последняя проверка ','Last check ')}{date(w.checked)}{' · '}
          {interval===0?l('Автопроверки выключены','Automatic checks off'):blocked>Date.now()?l('Пауза площадки до ','Marketplace cooldown until ')+date(blocked):
            next>Date.now()?l('Следующая проверка около ','Next check around ')+date(next):l('Ожидает проверки','Check queued')}</p>
        {w.error && <p role="status">{l('Цена не обновлена','Price unavailable')} · {w.error==='VERIFICATION'?l('Площадка запросила проверку. Цену можно сохранить из открытой карточки.','The site requested verification. Save the displayed price from the product tab.'):w.error==='OPEN_CARD_REQUIRED'?l('Android: откройте карточку WB и сохраните цену из вкладки.','Android: open the WB product and save its displayed price.'):w.error==='NO_PRICE'?l('Нет цены в карточке','No product price'):w.error==='PERMISSION'?l('Нет доступа к сайту','Site permission missing'):w.error}</p>}
        <div class="watch-actions"><label><input type="checkbox" checked={w.notify} onChange={()=>void action(w,'notify')}/> {l('Уведомлять о снижении','Notify on price drops')}</label>
        <div class="watch-frequency"><label for={'interval-'+w.id}>{l('Интервал','Interval')}</label>
          <select class="field" id={'interval-'+w.id} disabled={busy} value={w.intervalMinutes==null?'default':String(w.intervalMinutes)}
            onChange={e=>void changeInterval(e.currentTarget.value==='default'?null:Number(e.currentTarget.value) as WatchMinutes,w.id)}>
            <option value="default">{l('Общий','Default')} · {intervalLabel(minutes)}</option>
            {WATCH_INTERVALS.map(n=><option key={n} value={String(n)}>{intervalLabel(n)}</option>)}
          </select></div>
        <button class="link" onClick={()=>openCalculator(w.id)}>{l('Рассчитать пошлину','Calculate customs')}</button>
        <button class="link" onClick={()=>ask(l('Удалить товар и его историю цен?','Delete this item and its price history?'),()=>void action(w,'remove'))}>{l('Удалить','Remove')}</button></div>
        <details><summary>{l('История замеров','Price history')} ({w.points.length})</summary>
          <div class="watch-history-export"><span class="muted small">{l('Экспорт истории товара','Export product history')}</span>
            <button class="btn sm" disabled={!w.points.length} onClick={()=>exportHistory('csv',[w])}>CSV</button>
            <button class="btn sm" disabled={!w.points.length} onClick={()=>exportHistory('json',[w])}>JSON</button>
          </div><ul class="hist-list">
        {w.points.slice().reverse().map(s=><li key={s.at}>{date(s.at)} · {s.source==='page'?l('Вкладка','Tab'):s.source==='browser'?l('Браузер WB','WB browser'):l('Фоновая проверка','Background check')} · <b>{money(s.price,s.currency)}</b><div class="muted small">{offers(s)}</div></li>)}</ul></details>
      </article>;
    })}
    <details id="customs" ref={calculatorRef} class="customs-tools" onToggle={e=>{if(e.currentTarget.open)setCalculator(prev=>prev??{id:'',revision:0});}}>
      <summary>{l('Калькулятор таможни','Customs calculator')}</summary>
      {calculator&&<CustomsCalculator key={calculator.revision} initialId={calculator.id} ru={ru}/>}
    </details>
  </section>;
}
