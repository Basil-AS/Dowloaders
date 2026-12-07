import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { listWatches } from '../../core/watch-storage';
import { WATCH_PREFIX, type Watch, type PricePoint } from '../../core/price-watch';

function Trend({points,label}:{points:PricePoint[];label:string}) {
  const latest=points.at(-1);
  const valid = points.filter(p=>p.price!=null && p.currency===latest?.currency && p.source===latest?.source);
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
  const l = (r:string,e:string)=>ru?r:e;
  const date = (n:number)=>new Date(n).toLocaleString(ru?'ru-RU':'en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const money = (v:number|null, c:string|null)=>v==null?'—':v.toLocaleString(ru?'ru-RU':'en-GB')+' '+(c==='RUB'?'₽':c??'');
  useEffect(()=>{
    let revision=0;
    async function refresh() {
      const current=++revision;
      const watches=await listWatches();
      if (current===revision) setItems(watches.sort((a,b)=>a.title.localeCompare(b.title)));
    }
    const change=(changes:Record<string,unknown>)=>{if(Object.keys(changes).some(k=>k.startsWith(WATCH_PREFIX))) void refresh();};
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
  return <section id="monitor"><h2>{l('Мониторинг цен','Price watch')}</h2>
    <p class="muted">{items.length ? l('Проверка каждые 11 часов, пока браузер работает. История хранит последние 180 замеров.','Checks every 11 hours while the browser is running. History keeps the last 180 observations.')
      : l('Откройте карточку Ozon или AliExpress.ru и нажмите «Следить за ценой» в расширении.','Open an Ozon or AliExpress.ru product and choose Track price in the extension.')}</p>
    {error && <p role="alert">{error}</p>}
    {items.map(w=>{
      const p=w.points.at(-1);
      const comparable=w.points.filter(x=>x.currency===p?.currency && x.source===p?.source && x.price!=null);
      const offers=(s:PricePoint)=>[s.dutyRub!=null?l('Пошлина площадки ','Marketplace duty ')+(s.dutyApproximate?'≈ ':'')+money(s.dutyRub,'RUB'):'',
        s.customs?.estimate? (s.customs.scope==='unknown'?l('При ввозе ','If imported '):l('Расчёт ','Estimate '))+
          (s.customs.estimate.lowerBound?l('от ','from '):'≈ ')+money(s.customs.estimate.amountRub,'RUB'):'',
        s.customs?.weight?l('Вес ','Weight ')+s.customs.weight.kg+' '+l('кг','kg')+' ('+(s.customs.weight.kind==='gross'?l('брутто','gross'):l('товар','product'))+')':'',
        s.customs?.rate?l('ЦБ ','CBR ')+money(s.customs.rate.rubPerEur,'RUB')+'/€ · '+s.customs.rate.effectiveDate+(s.customs.rate.provider?' (JSON)':''):'',
        s.currency==='RUB'&&s.price!=null&&s.dutyRub!=null?l('Цена + пошлина площадки ','Price + marketplace duty ')+money(s.price+s.dutyRub,'RUB'):'',
        s.original!=null?l('До скидки ','Original ')+money(s.original,s.currency):'',
        s.discount!=null?'−'+s.discount+'%':'',s.card!=null?l('По карте ','Card ')+money(s.card,s.currency):'',
        s.coupon!=null?l('С купоном ','With coupon ')+money(s.coupon,s.currency):'',...s.terms,
        s.offer?l('Анонс: ','Upcoming: ')+s.offer:''].filter(Boolean).join(' · ');
      return <article class="watch-item" key={w.id}><div class="watch-top"><div><span class="faint">{w.market} · {w.id.split(':').slice(1).join(' / ')}</span>
        <h3><a href={w.url} target="_blank" rel="noreferrer">{w.title}</a></h3></div>
        <strong class="watch-price">{p?money(p.price,p.currency):'—'}</strong></div>
        {p && <><p class="muted">{offers(p)}</p><Trend points={w.points} label={l('График обычной цены из одного источника','Regular price history from one source')}/></>}
        {comparable.length>1 && <p class="small">{date(comparable[0]!.at)} — {date(comparable.at(-1)!.at)} · {l('Минимум ','Low ')}{money(Math.min(...comparable.map(x=>x.price!)),p!.currency)}</p>}
        <p class="faint small">{l('Последняя проверка ','Last check ')}{date(w.checked)}</p>
        {w.error && <p role="status">{l('Цена не обновлена','Price unavailable')} · {w.error==='VERIFICATION'?l('Площадка запросила проверку. Цену можно сохранить из открытой карточки.','The site requested verification. Save the displayed price from the product tab.'):w.error==='NO_PRICE'?l('Нет цены в карточке','No product price'):w.error==='PERMISSION'?l('Нет доступа к сайту','Site permission missing'):w.error}</p>}
        <div class="watch-actions"><label><input type="checkbox" checked={w.notify} onChange={()=>void action(w,'notify')}/> {l('Уведомлять о снижении','Notify on price drops')}</label>
        <a class="link" href={'#customs?watch='+encodeURIComponent(w.id)}>{l('Рассчитать пошлину','Calculate customs')}</a>
        <button class="link" onClick={()=>ask(l('Удалить товар и его историю цен?','Delete this item and its price history?'),()=>void action(w,'remove'))}>{l('Удалить','Remove')}</button></div>
        <details><summary>{l('История замеров','Price history')} ({w.points.length})</summary><ul class="hist-list">
        {w.points.slice().reverse().map(s=><li key={s.at}>{date(s.at)} · {s.source==='page'?l('Вкладка','Tab'):l('Фоновая проверка','Background check')} · <b>{money(s.price,s.currency)}</b><div class="muted small">{offers(s)}</div></li>)}</ul></details>
      </article>;
    })}
  </section>;
}
