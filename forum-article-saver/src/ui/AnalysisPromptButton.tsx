import { useEffect, useRef, useState } from 'preact/hooks';
import { copyTextToClipboard } from '../core/clipboard';
import { ANALYSIS_PROMPT_VERSION, buildAnalysisPrompt, estimatePromptTokens, type AnalysisKind } from '../core/analysis-prompt';
import type { Format, Lang } from '../core/types';
import { IconSparkles } from './icons';

type Props = { kind: AnalysisKind; lang: Lang; promptLang?: Lang; format: Format; labelled?: boolean; shortLabel?:string; previewButton?: boolean; onPreviewAvailable?: (open:()=>void)=>void };

export function PromptLanguageSelect({lang,value,onChange}:{lang:Lang;value:Lang;onChange:(value:Lang)=>void}) {
  const label=lang==='ru'?'Язык':'Language';
  return <label class="prompt-language-select">
    <span>{label}</span>
    <select class="field" aria-label={label} value={value} onChange={event=>onChange(event.currentTarget.value as Lang)}>
      <option value="ru">Русский</option>
      <option value="en">English</option>
    </select>
  </label>;
}

export function PromptPreview({ kind, lang, promptLang = lang, format }: Props) {
  const prompt = buildAnalysisPrompt({version:ANALYSIS_PROMPT_VERSION,kind,lang:promptLang,format});
  return <>
    <p class="small">{lang === 'ru'
      ? 'Копируется только инструкция. Файл приложите самостоятельно.'
      : 'Only the prompt is copied. Attach the file yourself.'}</p>
    <p class="small muted">{lang==='ru'?`Шаблон v${ANALYSIS_PROMPT_VERSION} · инструкция: около ${estimatePromptTokens(prompt)} токенов`:`Template v${ANALYSIS_PROMPT_VERSION} · prompt only: about ${estimatePromptTokens(prompt)} tokens`}</p>
    <textarea readOnly aria-label={lang === 'ru' ? 'Промпт' : 'Prompt'}
      value={prompt} onFocus={event => event.currentTarget.select()}
      style={{width: '100%', height: 'min(42vh, 20rem)', resize: 'none', font: 'inherit', whiteSpace: 'pre-wrap'}} />
  </>;
}

/** Both paths use the same local template. No page content or clipboard reads. */
export function AnalysisPromptButton(props: Props) {
  const { kind, lang, promptLang = lang, format } = props;
  const ru = lang === 'ru';
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  useEffect(() => { setStatus('idle'); }, [kind, lang, promptLang, format]);
  useEffect(() => { props.onPreviewAvailable?.(() => () => dialog.current?.showModal()); }, [props.onPreviewAvailable]);
  useEffect(() => {
    if (status === 'idle') return;
    const timer = setTimeout(() => setStatus('idle'), 2500);
    return () => clearTimeout(timer);
  }, [status]);
  const label = ru ? 'Копировать промпт для ИИ' : 'Copy AI analysis prompt';
  const preview = ru ? 'Просмотреть промпт' : 'Preview prompt';
  const notice = status === 'copied'
    ? (ru ? 'Промпт скопирован. Приложите экспортированный файл.' : 'Prompt copied. Attach the exported file.')
    : status === 'error' ? (ru ? 'Выделите текст промпта и скопируйте вручную' : 'Select the prompt and copy manually') : '';
  async function copy() {
    try {
      await copyTextToClipboard(buildAnalysisPrompt({version:ANALYSIS_PROMPT_VERSION,kind,lang:promptLang,format}));
      setStatus('copied');
    } catch {
      setStatus('error');
      if (!dialog.current?.open) dialog.current?.showModal();
    }
  }
  return <div class="analysis-prompt-control">
    <button type="button" class={props.labelled||props.shortLabel?"btn sm analysis-prompt labelled":"icon-btn analysis-prompt"} data-state={status}
      aria-label={label} title={notice || label} onClick={copy}>
      {status === 'copied' ? '✓' : status === 'error' ? '!' : props.shortLabel?<IconSparkles />:props.labelled?(ru?'Промпт для ИИ':'AI prompt'):<IconSparkles />}
      {props.shortLabel&&<span>{props.shortLabel}</span>}
    </button>
    <span class="analysis-prompt-notice" role="status">{notice}</span>
    {props.previewButton!==false&&<button type="button" class="icon-btn" aria-haspopup="dialog" aria-label={preview}
      title={preview} onClick={() => dialog.current?.showModal()}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>
      </svg>
    </button>}
    <dialog ref={dialog} aria-label={preview}
      style={{width:'90%', background:'var(--surface)', color:'var(--fg)', border:'1px solid var(--line)', borderRadius:'10px', textAlign:'left'}}>
      <strong>{preview} · {format.toUpperCase()}</strong>
      <PromptPreview {...props} />
      <div role="status" class="small">{notice}</div>
      <div style={{display:'flex', gap:'8px', marginTop:'8px'}}>
        <button type="button" class="btn primary" onClick={copy}>{ru ? 'Копировать' : 'Copy'}</button>
        <button type="button" class="btn" onClick={() => dialog.current?.close()}>{ru ? 'Закрыть' : 'Close'}</button>
      </div>
    </dialog>
  </div>;
}
