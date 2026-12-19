import type {Lang} from '../core/types';
import {plural} from '../core/i18n';
import {IconPause,IconPlay,IconStop} from './icons';

/** Persistent recording controls remain available while the user visits another page. */
export function CollectionRecordingStrip({lang,items,queued,paused,busy,onToggle,onStop}:{
  lang:Lang;items:number;queued:number;paused:boolean;busy:boolean;onToggle:()=>void;onStop:()=>void;
}){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  return <div class="collection-recording-strip" role="status" aria-live="polite">
    <span class={`collection-recording-indicator${paused?' is-paused':''}`} aria-hidden="true"/>
    <span class="collection-recording-copy"><strong>{paused?l('Сбор приостановлен','Collection paused'):l('Запись коллекции','Collection recording')}</strong>
      <span>{items} {plural(lang,items,ru?['товар','товара','товаров']:['product','products'])} · {queued} {l('в очереди','queued')}</span></span>
    <button class="icon-btn" type="button" aria-label={paused?l('Продолжить запись','Resume collection'):l('Пауза записи','Pause collection')} disabled={busy} onClick={onToggle}>
      {paused?<IconPlay/>:<IconPause/>}
    </button>
    <button class="icon-btn" type="button" aria-label={l('Стоп и скачать','Stop & download')} disabled={busy} onClick={onStop}><IconStop/></button>
  </div>;
}
