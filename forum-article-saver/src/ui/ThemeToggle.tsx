import { useEffect, useState } from 'preact/hooks';
import type { Lang, Theme, Settings } from '../core/types';
import { IconSun, IconMoon } from './icons';
import {Check,ChevronRight} from 'lucide-preact';

const query = '(prefers-color-scheme: dark)';

export function ThemeToggle({lang, theme, onChange}: {lang: Lang; theme: Theme; onChange: (v: Theme) => void}) {
  const [night, setNight] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setNight(media.matches);
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, []);
  const dark = theme === 'dark' || (theme === 'system' && night);
  const title = lang === 'ru' ? dark ? 'Включить светлую тему' : 'Включить тёмную тему'
    : dark ? 'Use light theme' : 'Use dark theme';
  return <button type="button" class="icon-btn theme-toggle" title={title}
    aria-label={lang === 'ru' ? 'Переключить тему' : 'Change theme'}
    onClick={() => onChange(dark ? 'light' : 'dark')}>
    {dark ? <IconSun /> : <IconMoon />}
  </button>;
}

const accents = [
  ['auto', 'Авто', 'Auto'], ['browser', 'Браузер', 'Browser'], ['system', 'Система', 'System'],
  ['preset','Палитра','Palette'], ['custom', 'Свой цвет', 'Custom']
] as const;
const palettes = [
  ['sage', 'Шалфей', 'Sage'], ['graphite', 'Графит', 'Graphite'], ['slate', 'Сланец', 'Slate'],
  ['lavender', 'Лаванда', 'Lavender'], ['sand', 'Песок', 'Sand']
] as const;
const paletteColors: Record<NonNullable<Settings['preset']>, string> = {
  sage: '#526b5c', graphite: '#555b60', slate: '#526b83', lavender: '#756990', sand: '#8a7057'
};

export function AccentSelect({lang, settings, onChange}: {
  lang: Lang; settings: Settings; onChange: (change: Partial<Settings>) => void;
}) {
  const ru = lang === 'ru';
  return <>
    <fieldset class="palette-picker">
      <legend>{ru ? 'Палитра' : 'Palette'}</legend>
      <div class="palette-options">
        {palettes.map(([value,name,en])=><button type="button" key={value}
          class="palette-swatch" style={{'--swatch':paletteColors[value]}}
          aria-label={ru?name:en} aria-pressed={settings.preset===value}
          onClick={()=>onChange({preset:value})}>
          <span class="palette-color" aria-hidden="true"/>
          <span class="palette-name">{ru?name:en}</span>
          {settings.preset===value&&<Check class="palette-check" size={16} strokeWidth={2} aria-hidden="true"/>}
        </button>)}
      </div>
    </fieldset>
    <div class="accent-select">
      <label for="o-accent">{ru ? 'Источник акцента' : 'Accent source'}</label>
      <p class="accent-hint">{ru ? 'Порядок fallback: браузер → система → пресет' : 'Fallback order: browser → system → preset'}</p>
      <div class="accent-control">
        <select class="field" id="o-accent" value={settings.accent}
          onChange={e => onChange({accent: e.currentTarget.value as Settings['accent']})}>
          {accents.map(([value, name, en]) => <option value={value} key={value}>{ru ? name : en}</option>)}
        </select>
      </div>
    </div>
    {settings.accent === 'custom' && <div class="accent-select custom-accent-select">
      <label for="o-custom-accent">{ru ? 'Свой цвет' : 'Custom color'}</label>
      <p class="accent-hint">{ru ? 'Применяется только при выборе ручного акцента' : 'Only used when the custom accent is selected'}</p>
      <label class="field custom-accent-field" for="o-custom-accent">
        <span>{(settings.customAccent ?? '#426d61').toUpperCase()}</span><ChevronRight size={16} strokeWidth={1.8} aria-hidden="true"/>
        <input id="o-custom-accent" type="color" aria-label={ru ? 'Свой цвет' : 'Custom color'}
          value={settings.customAccent ?? '#426d61'} onInput={e => onChange({customAccent:e.currentTarget.value})}/>
      </label>
    </div>}
  </>;
}
