/** One action order and accessible group across product adapters.
 * Collection export controls remain independent. */
export function CommerceCardActions({ru,busy,disabled=false,download,copy,ai,refresh,page=false}:{
  ru:boolean;busy:boolean;disabled?:boolean;download:()=>void;copy:()=>void;ai?:()=>void;refresh?:()=>void;page?:boolean;
}){
  return <div class="actions commerce-card-actions" role="group" aria-label={ru?'Действия с карточкой':'Product actions'}>
    <button class="btn primary" disabled={busy||disabled} onClick={download}>{page?(ru?'Скачать страницу':'Download page'):(ru?'Скачать':'Download')}</button>
    <button class="btn" disabled={busy||disabled} onClick={copy}>{ru?'Копировать':'Copy'}</button>
    {ai&&<button class="btn" disabled={busy||disabled} onClick={ai}>{ru?'Для ИИ':'For AI'}</button>}
    {refresh&&<button class="btn" disabled={busy} onClick={refresh}>{ru?'Обновить':'Refresh'}</button>}
  </div>;
}
