import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { customsInput, type CustomsSnapshot } from '../core/customs';
import type { Product } from '../core/price-watch';

/** Keep the main popup compact. Real marketplace quotes remain separate and preferred. */
export function CustomsPreview({product,ru}:{product:Product;ru:boolean}) {
  const input=customsInput(product);
  const [snapshot,setSnapshot]=useState<CustomsSnapshot | null>(null);
  useEffect(()=>{
    let active=true;
    setSnapshot(null);
    if (input.quoteRub == null && input.automatic && input.priceRub != null) {
      void browser.runtime.sendMessage({type:'price-watch',action:'customs-preview',product})
        .then((r:{customs?:CustomsSnapshot}|undefined)=>{if(active)setSnapshot(r?.customs??null);},()=>{});
    }
    return ()=>{active=false;};
  },[product]);
  const s=snapshot;
  if (input.quoteRub != null || !s?.estimate || s.priceRub !== input.priceRub) return null;
  const l=(r:string,e:string)=>ru?r:e;
  const fmt=(n:number)=>n.toLocaleString(ru?'ru-RU':'en-GB')+' ₽';
  return <p class="muted small">{s.scope==='unknown'?l('При ввозе: ','If imported: '):l('Таможня (оценка): ','Customs estimate: ')}
    {s.estimate.lowerBound?l('от ','from '):'≈ '}{fmt(s.estimate.amountRub)}
    {' · '}{l('без гарантии','not a checkout quote')}</p>;
}
