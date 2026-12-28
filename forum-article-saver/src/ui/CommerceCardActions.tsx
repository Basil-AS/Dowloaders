import {RefreshCw} from 'lucide-preact';
import {IconCopy,IconDownload,IconSparkles} from './icons';

/** One action order and accessible group across product adapters.
 * Single product cards are copy-only; collection export controls remain independent. */
export function CommerceCardActions({ru,busy,disabled=false,download,copy,ai,refresh,page=false,layout='default',primaryLabel}:{
  ru:boolean;busy:boolean;disabled?:boolean;download?:()=>void;copy:()=>void;ai?:()=>void;refresh?:()=>void;page?:boolean;layout?:'default'|'compact';primaryLabel?:string;
}){
  const copyPrimary = !download;
  const refreshLabel = ru ? 'Обновить' : 'Refresh';
  return <div class={`actions commerce-card-actions${layout==='compact'?' commerce-card-actions-compact':''}${copyPrimary?' commerce-card-actions-copy-only':''}${refresh?' commerce-card-actions-with-refresh':''}`} role="group" aria-label={ru?'Действия с карточкой':'Product actions'}>
    {download&&<button class="btn primary" disabled={busy||disabled} onClick={download}><IconDownload/>{primaryLabel??(page?(ru?'Скачать страницу':'Download page'):(ru?'Скачать':'Download'))}</button>}
    <button class={copyPrimary?'btn primary':'btn'} disabled={busy||disabled} onClick={copy}>{(layout==='compact'||copyPrimary)&&<IconCopy/>}{ru?'Копировать':'Copy'}</button>
    {ai&&<button class="btn" disabled={busy||disabled} onClick={ai}>{(layout==='compact'||copyPrimary)&&<IconSparkles/>}{ru?'Для ИИ':'For AI'}</button>}
    {refresh&&<button type="button" class="icon-btn commerce-refresh-btn" disabled={busy} aria-label={refreshLabel} title={refreshLabel} onClick={refresh}><RefreshCw size={15} strokeWidth={1.7} aria-hidden="true"/></button>}
  </div>;
}
