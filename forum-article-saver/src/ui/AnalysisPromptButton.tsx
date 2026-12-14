import {useEffect,useState} from 'preact/hooks';
import {copyTextToClipboard} from '../core/clipboard';
import {buildAnalysisPrompt,type AnalysisKind} from '../core/analysis-prompt';
import type {Format,Lang} from '../core/types';
/** Same control for every adapter; never copies exported content or uploads anything. */
export function AnalysisPromptButton({kind,lang,format}:{kind:AnalysisKind;lang:Lang;format:Format}){
  const ru=lang==='ru';
  const [status,setStatus]=useState<'idle'|'copied'|'error'>('idle');
  useEffect(()=>{setStatus('idle');},[kind,lang,format]);
  useEffect(()=>{if(status==='idle')return;const timer=setTimeout(()=>setStatus('idle'),2500);return()=>clearTimeout(timer);},[status]);
  const label=ru?'Копировать промпт для ИИ':'Copy AI analysis prompt';
  const notice=status==='copied'?(ru?'Промпт скопирован. Приложите экспортированный файл.':'Prompt copied. Attach the exported file.'):status==='error'?(ru?'Не удалось скопировать промпт':'Could not copy prompt'):'';
  return <span class="analysis-prompt-control">
    <button type="button" class="icon-btn analysis-prompt" data-state={status} aria-label={label} title={notice||label} onClick={()=>{void copyTextToClipboard(buildAnalysisPrompt(kind,lang,format)).then(()=>setStatus('copied'),()=>setStatus('error'));}}>{status==='copied'?'✓':status==='error'?'!':ru?'ИИ':'AI'}</button>
    <span class="analysis-prompt-notice" role="status">{notice}</span>
  </span>;
}
