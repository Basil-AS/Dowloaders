import {useEffect,useState} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {currencyCode,moscowDate,rubleEquivalent,validExchangeRates,type ExchangeRates} from '../core/exchange-rates';
import type {Msg} from '../core/messages';
export type PriceForPreview={price:number|null;currency:string|null};
export function foreignCurrencies(prices:readonly PriceForPreview[]):string[]{
  return [...new Set(prices.flatMap(p=>{
    const code=currencyCode(p.currency);
    return p.price!=null&&Number.isFinite(p.price)&&p.price>=0&&code&&code!=='RUB'?[code]:[];
  }))];
}
export function useExchangeRates(currencies:string[]):ExchangeRates|null|undefined{
  const day=moscowDate(),needed=currencies.join(',');
  const [state,setState]=useState<ExchangeRates|null|undefined>(undefined);
  useEffect(()=>{
    let live=true;setState(undefined);
    if(needed)void browser.runtime.sendMessage({type:'fas/exchange-rates',currencies:currencies.slice(0,20)} satisfies Msg).then((r:{rates?:unknown}|undefined)=>{
      if(live)setState(validExchangeRates(r?.rates,day)?r.rates:null);
    },()=>{if(live)setState(null);});
    return()=>{live=false;};
  },[needed,day]);
  return needed&&state&&validExchangeRates(state,day)?state:needed&&state===null?null:undefined;
}
const money=(n:number,ru:boolean)=>n.toLocaleString(ru?'ru-RU':'en-GB',{maximumFractionDigits:2});
export function RubleEquivalent({price,currency,table,ru}:{price:number|null;currency:string|null;table:ExchangeRates|null|undefined;ru:boolean}){
  const value=rubleEquivalent(price,currency,table);
  return value==null?null:<span class="fx-equivalent" data-currency={currencyCode(currency)??undefined}> · ≈ {money(value,ru)} ₽</span>;
}
export function ExchangeRateNote({currencies,table,ru}:{currencies:readonly string[];table:ExchangeRates|null|undefined;ru:boolean}){
  if(!currencies.length)return null;
  const pairs=table?currencies.flatMap(code=>{const rate=rubleEquivalent(1,code,table);return rate!=null&&rate>0?['1 '+code+' = '+money(rate,ru)+' ₽']:[];}):[];
  const source=table?.source==='frankfurter'?'Frankfurter':table?.source==='exchange-rate-api'?'ExchangeRate-API':
    (ru?'ЦБ РФ':'CBR')+(table?.provider?(ru?' (зеркало)':' (mirror)'):'');
  const label=table&&pairs.length?(table.cached?(ru?'Кэш · ':'Cached · '):'')+source+' '+table.effectiveDate+' · '+pairs.join(' · ')+(pairs.length<currencies.length?(ru?' · не все курсы доступны':' · some rates unavailable'):''):
    table===undefined?(ru?'Загрузка курса…':'Loading rates…'):(ru?'Курс недоступен':'Rate unavailable');
  return <p class="fx-note">{label}{pairs.length>0&&(ru?' · ориентировочно, без комиссии':' · indicative, excluding fees')}{table?.source==='exchange-rate-api'&&<> · <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">Rates By Exchange Rate API</a></>}</p>;
}
export function CurrencyPreview({price,currency,ru}:PriceForPreview&{ru:boolean}){
  const codes=foreignCurrencies([{price,currency}]),table=useExchangeRates(codes);
  if(!codes.length)return null;
  return <><p class="small"><RubleEquivalent price={price} currency={currency} table={table} ru={ru}/></p><ExchangeRateNote currencies={codes} table={table} ru={ru}/></>;
}
