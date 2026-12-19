import {useState} from 'preact/hooks';
import {detectStore,type StoreTarget} from '../sites/stores';
import type {Lang} from '../core/types';

export function StoreUrlForm({lang,onTarget}:{lang:Lang;onTarget:(value:StoreTarget)=>void}){
  const ru=lang==='ru',[value,setValue]=useState(''),[error,setError]=useState(false);
  return <form class="store-url-form listing-form" onSubmit={event=>{
    event.preventDefault();
    const target=detectStore(value.trim());
    if(!target){setError(true);return;}
    setError(false);onTarget(target);
  }}>
    <label for="listing-url">{ru?'Ссылка магазина':'Store URL'}</label>
    <input id="listing-url" type="url" required class="field" value={value} aria-invalid={error||undefined} onInput={event=>{setValue(event.currentTarget.value);setError(false);}}/>
    <button class="btn primary" type="submit">{ru?'Продолжить':'Continue'}</button>
    <p role="status">{error?(ru?'Этот адрес не поддерживается.':'Unsupported listing URL.'):''}</p>
  </form>;
}
