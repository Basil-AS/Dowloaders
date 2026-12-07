import { useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { estimateRuCustomsPayment, moscowDate, RU_CUSTOMS_RULES, type CustomsRate } from '../../core/customs';
import type { Watch } from '../../core/price-watch';

export function CustomsCalculator({items,ru}:{items:Watch[];ru:boolean}) {
  const [selected,setSelected]=useState('');
  const [price,setPrice]=useState('');
  const [weight,setWeight]=useState('');
  const [rate,setRate]=useState<CustomsRate|null>(null);
  const [busy,setBusy]=useState(false);
  const [attempted,setAttempted]=useState(false);
  const l=(r:string,e:string)=>ru?r:e;
  const fmt=(n:number)=>n.toLocaleString(ru?'ru-RU':'en-GB')+' ₽';
  const point=items.find(w=>w.id===selected)?.points.at(-1);
  const cardWeight=point?.customs?.weight;
  const supported=moscowDate()<RU_CUSTOMS_RULES.reviewBefore;
  const liveRate=rate?.requestDate===moscowDate()?rate:null;
  const calc=supported&&liveRate&&price.trim() ? estimateRuCustomsPayment(Number(price),liveRate.rubPerEur,weight.trim()?Number(weight):null):null;
  async function loadRate() {
    setBusy(true);setAttempted(true);
    try {
      const r=await browser.runtime.sendMessage({type:'price-watch',action:'customs-rate'}) as {rate?:CustomsRate|null}|undefined;
      setRate(r?.rate??null);
    } catch {setRate(null);}
    finally {setBusy(false);}
  }
  function select(id:string) {
    setSelected(id);
    const p=items.find(w=>w.id===id)?.points.at(-1);
    setPrice(p?.currency==='RUB'&&p.price!=null?String(p.price):'');
    setWeight(p?.customs?.weight?.kind==='gross'?String(p.customs.weight.kg):'');
  }
  return <details class="ozon-meta" onToggle={e=>{if(e.currentTarget.open&&!liveRate&&!busy&&!attempted)void loadRate();}}>
    <summary>{l('Инструменты · калькулятор таможни (РФ)','Tools · customs calculator (Russia)')}</summary>
    <div class="row"><label for="customs-product">{l('Товар','Product')}</label>
      <select id="customs-product" class="field" value={selected} onChange={e=>select(e.currentTarget.value)}>
        <option value="">{l('Вручную','Manual')}</option>
        {items.map(w=><option key={w.id} value={w.id}>{w.title}</option>)}
      </select></div>
    <div class="row"><label for="customs-price">{l('Цена посылки, ₽','Parcel value, RUB')}</label>
      <input id="customs-price" class="field" type="number" min="0" step="0.01" value={price} onInput={e=>setPrice(e.currentTarget.value)}/></div>
    <div class="row"><label for="customs-weight">{l('Вес брутто, кг','Gross weight, kg')}</label>
      <input id="customs-weight" class="field" type="number" min="0" step="0.001" value={weight} onInput={e=>setWeight(e.currentTarget.value)}/></div>
    {cardWeight?.kind==='product'&&<p class="muted small">{l('Вес товара без подтверждения упаковки: ','Card weight, packaging unconfirmed: ')}{cardWeight.kg} {l('кг','kg')}</p>}
    <p class="muted small">{liveRate?l('Курс ЦБ: ','CBR rate: ')+fmt(liveRate.rubPerEur)+' / € · '+liveRate.effectiveDate
      :busy?l('Получение курса…','Loading rate…'):l('Курс недоступен','Rate unavailable')}
      {' '}<button class="link" disabled={busy} onClick={()=>void loadRate()}>{l('Обновить','Refresh')}</button></p>
    {!supported?<p role="status">{l('Правила требуют проверки после 31.12.2026. Расчёт приостановлен.','Rules require review after 2026-12-31. Calculation paused.')}</p>
      :calc&&<p role="status"><strong>{calc.totalRub==null?l('От ','From '):'≈ '}{fmt(calc.totalRub??calc.valueOnlyRub)}</strong>
        {calc.totalRub==null?' · '+l('вес неизвестен','gross weight unknown'):''}</p>}
    <p class="muted small">{l('Оценка для одной посылки при ввозе в РФ; стоимость и вес карточки не равны таможенной декларации. Возможны комиссии перевозчика.','Estimate for one parcel imported into Russia; card price and weight are not a customs declaration. Carrier fees may apply.')}
      {' '}<a href={RU_CUSTOMS_RULES.sourceUrl} target="_blank" rel="noreferrer">{l('Правила','Rules')}</a></p>
  </details>;
}
