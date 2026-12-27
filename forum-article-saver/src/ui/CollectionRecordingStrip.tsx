import type {Lang} from '../core/types';
import {plural} from '../core/i18n';
import {IconPause,IconPlay,IconStop} from './icons';

/** Persistent recording controls remain available while the user visits another page. */
export function CollectionRecordingStrip({lang,items,queued,paused,busy,toggleDisabled,subtitle,onToggle,onStop}:{
  lang:Lang;items:number;queued?:number;paused:boolean;busy:boolean;toggleDisabled?:boolean;subtitle?:string;onToggle:()=>void;onStop:()=>void;
}){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  const toggleLabel=paused?l('Продолжить запись','Resume collection'):l('Пауза записи','Pause collection');
  const stopLabel=l('Стоп и скачать','Stop & download');
  const countText=`${items} ${plural(lang,items,ru?['товар','товара','товаров']:['product','products'])}`;
  const meta=subtitle??(queued!=null?`${countText} · ${queued} ${l('в очереди','queued')}`:countText);
  return <div class="collection-recording-strip" role="status" aria-live="polite">
    <span class={`collection-recording-indicator${paused?' is-paused':''}`} aria-hidden="true"/>
    <span class="collection-recording-copy"><strong>{paused?l('Сбор приостановлен','Collection paused'):l('Запись коллекции','Collection recording')}</strong>
      <span>{meta}</span></span>
    <div class="collection-recording-actions">
      <button class={`icon-btn recording-btn-toggle${paused?' is-paused':''}`} type="button" title={toggleLabel} aria-label={toggleLabel} disabled={busy||toggleDisabled} onClick={onToggle}>
        {paused?<IconPlay/>:<IconPause/>}
      </button>
      <button class="icon-btn recording-btn-stop" type="button" title={stopLabel} aria-label={stopLabel} disabled={busy} onClick={onStop}><IconStop/></button>
    </div>
  </div>;
}
