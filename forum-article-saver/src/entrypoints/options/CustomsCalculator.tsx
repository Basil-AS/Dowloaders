import { bestPayment } from '../../core/price-total';
import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { estimateRuCustomsPayment, moscowDate, validRate, RU_CUSTOMS_RULES, type CustomsRate } from '../../core/customs';
import { WATCH_PREFIX, type Watch } from '../../core/price-watch';
import { listWatches } from '../../core/watch-storage';

const decimal=(s:string):number|null=>{
  const v=s.trim().replace(/[\s\u00a0\u202f]/g,'').replace(',','.');
  if(!/^\d+(?:\.\d+)?$/.test(v))return null;
  const n=Number(v);return Number.isFinite(n)?n:null;
};
const shortTitle=(s:string)=>s.length>95?s.slice(0,92)+'…':s;

export function CustomsCalculator({ru,initialId=''}:{ru:boolean;initialId?:string}) {
  const [items,setItems]=useState<Watch[]>([]);
  const [selected,setSelected]=useState('');
  const [price,setPrice]=useState('');
  const [weight,setWeight]=useState('');
  const [rate,setRate]=useState<CustomsRate|null>(null);
  const [manualRate,setManualRate]=useState<string|null>(null);
  const [busy,setBusy]=useState(true);
  const [loadError,setLoadError]=useState(false);
  const l=(r:string,e:string)=>ru?r:e;
  const fmt=(n:number)=>n.toLocaleString(ru?'ru-RU':'en-GB',{maximumFractionDigits:2})+' ₽';
  const point=items.find(w=>w.id===selected)?.points.at(-1);
  const cardWeight=point?.customs?.weight;
  const today=moscowDate();
  const supported=today<RU_CUSTOMS_RULES.reviewBefore;
  const liveRate=validRate(rate,today)?rate:null;
  const priceValue=decimal(price),weightValue=decimal(weight);
  const rateValue=manualRate===null?liveRate?.rubPerEur??null:decimal(manualRate);
  const calc=supported&&rateValue!==null&&priceValue!==null&&(!weight.trim()||weightValue!==null)
    ? estimateRuCustomsPayment(priceValue,rateValue,weightValue):null;
  const selectedItem=items.find(w=>w.id===selected);

  function select(id:string,available=items) {
    const item=available.find(w=>w.id===id);
    setSelected(item?.id??'');
    const p=item?.points.at(-1);
    const amount=p?.customs?.priceRub??p?.price??(p?bestPayment(p).amount:null);
    setPrice(p?.currency==='RUB'&&amount!=null?String(amount):'');
    setWeight(p?.customs?.weight?.kind==='gross'?String(p.customs.weight.kg):'');
  }
  useEffect(()=>{
    let active=true,revision=0,first=true;
    const refresh=async()=>{
      const current=++revision;
      try{
        const list=(await listWatches()).sort((a,b)=>a.title.localeCompare(b.title));
        if(!active||current!==revision)return;
        setItems(list);setLoadError(false);
        if(first){first=false;if(initialId)select(initialId,list);}
      }catch{if(active)setLoadError(true);}
    };
    const changed=(changes:Record<string,unknown>)=>{if(Object.keys(changes).some(k=>k.startsWith(WATCH_PREFIX)))void refresh();};
    void refresh();browser.storage.local.onChanged.addListener(changed);
    return()=>{active=false;browser.storage.local.onChanged.removeListener(changed);};
  },[initialId]);

  async function loadRate(refresh=false) {
    setBusy(true);
    try {
      const r=await browser.runtime.sendMessage({type:'price-watch',action:'customs-rate',refresh}) as {rate?:CustomsRate|null}|undefined;
      const next=r?.rate??null;
      setRate(next);
      if(validRate(next,moscowDate())&&refresh)setManualRate(null);
    }catch{setRate(null);}
    finally{setBusy(false);}
  }
  useEffect(()=>{void loadRate();},[]);
  const badInput=(price.trim()&&priceValue===null)||(weight.trim()&&weightValue===null)||(manualRate!==null&&manualRate.trim()&&rateValue===null);
  return <div class="customs-page">
    <p class="muted small">{l('Ввоз одной посылки в РФ','One parcel imported into Russia')} · {RU_CUSTOMS_RULES.valueLimitEur} € / {RU_CUSTOMS_RULES.weightLimitKg} {l('кг','kg')}</p>
    <div class="customs-form">
      <div class="customs-wide customs-field">
        <label for="customs-product">{l('Товар из мониторинга','Tracked product')}</label>
        <select id="customs-product" class="field" value={selected} onChange={e=>select(e.currentTarget.value)}>
          <option value="">{l('Ввести данные вручную','Enter manually')}</option>
          {items.map(w=><option key={w.id} value={w.id}>{w.market+' · '+shortTitle(w.title)}</option>)}
        </select>
        {selectedItem&&<div class="muted small customs-product-title">{selectedItem.title}</div>}
        {loadError&&<p class="muted small">{l('Не удалось загрузить список товаров. Введите данные вручную.','Could not load tracked items. Enter values manually.')}</p>}
      </div>
      <div class="customs-field">
        <label for="customs-price">{l('Цена посылки, ₽','Parcel value, RUB')}</label>
        <input id="customs-price" class="field" inputMode="decimal" placeholder="0" value={price} onInput={e=>setPrice(e.currentTarget.value)}/>
      </div>
      <div class="customs-field">
        <label for="customs-weight">{l('Вес брутто, кг','Gross weight, kg')}</label>
        <input id="customs-weight" class="field" inputMode="decimal" placeholder={l('Неизвестен','Unknown')} value={weight} onInput={e=>setWeight(e.currentTarget.value)}/>
        {cardWeight?.kind==='product'&&<p class="muted small">{l('Вес товара: ','Product weight: ')}{cardWeight.kg} {l('кг (без подтверждения упаковки)','kg (packaging unconfirmed)')}</p>}
      </div>
      <div class="customs-field customs-wide">
        <label for="customs-rate">{l('Курс EUR/RUB','EUR/RUB rate')}</label>
        <div class="customs-rate-row">
          <input id="customs-rate" class="field" inputMode="decimal" placeholder={l('₽ за 1 €','RUB per EUR')} value={manualRate??(liveRate?String(liveRate.rubPerEur):'')} onInput={e=>setManualRate(e.currentTarget.value)}/>
          <button class="btn" type="button" disabled={busy} onClick={()=>void loadRate(true)}>{busy?l('Загрузка…','Loading…'):l('Обновить','Refresh')}</button>
          {manualRate!==null&&liveRate&&<button class="btn" onClick={()=>setManualRate(null)}>{l('Авто','Auto')}</button>}
        </div>
        <p class="muted small" role="status">{manualRate!==null?l('Ручной курс · только для текущего расчёта','Manual rate · for this estimate only'):
          liveRate?(liveRate.provider?l('ЦБ РФ через JSON-резерв','CBR via JSON fallback'):l('Банк России','Bank of Russia'))+' · '+liveRate.effectiveDate:
          busy?l('Получение официального курса…','Loading official rate…'):l('Курс не получен. Введите его вручную или повторите обновление.','Rate unavailable. Enter it manually or retry.')}</p>
      </div>
    </div>
    <div class="customs-result" aria-live="polite">
      {!supported?<p>{l('Правила требуют проверки после 31.12.2026. Расчёт приостановлен.','Rules require review after 2026-12-31. Calculation paused.')}</p>:
        calc?<><span class="muted small">{l('Расчётная доплата','Estimated surcharge')}</span>
          <strong class="customs-total">{calc.totalRub==null?l('От ','From '):'≈ '}{fmt(calc.totalRub??calc.valueOnlyRub)}</strong>
          <div class="customs-result-lines">
            <span>{l('Цена + доплата','Price + surcharge')}</span><b>{calc.totalRub==null?l('от ','from '):'≈ '}{fmt(priceValue!+(calc.totalRub??calc.valueOnlyRub))}</b>
            <span>{l('Лимит стоимости','Value limit')}</span><span>{fmt(RU_CUSTOMS_RULES.valueLimitEur*rateValue!)}</span>
            {point?.dutyRub!=null&&<><span>{l('Пошлина площадки','Marketplace duty')}</span><span>{point.dutyApproximate?'≈ ':''}{fmt(point.dutyRub)}</span></>}
          </div>
          {calc.totalRub===null&&<p class="muted small">{l('Вес брутто неизвестен — это нижняя граница.','Gross weight unknown — this is a lower bound.')}</p>}
        </>:<p class="muted">{badInput?l('Проверьте числовые значения.','Check numeric values.'):l('Введите цену и курс для расчёта.','Enter price and exchange rate to calculate.')}</p>}
    </div>
    <p class="muted small customs-note">{l('Оценка, не сумма декларации. Возможны комиссии перевозчика.','Estimate, not a customs declaration. Carrier fees may apply.')}
      {' · '}<a href={RU_CUSTOMS_RULES.sourceUrl} target="_blank" rel="noreferrer">{l('Правила','Rules')}</a>
      {' · '}<a href="https://www.cbr.ru/development/SXML/" target="_blank" rel="noreferrer">{l('ЦБ РФ','CBR')}</a>
      {' · '}<a href="https://www.cbr-xml-daily.ru/" target="_blank" rel="noreferrer">{l('Курсы ЦБ РФ в XML и JSON, API','CBR rates in XML and JSON, API')}</a></p>
  </div>;
}
