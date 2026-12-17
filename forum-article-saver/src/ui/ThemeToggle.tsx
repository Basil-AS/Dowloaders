import { useEffect, useState } from 'preact/hooks';
import type { Lang, Theme, Settings } from '../core/types';
import { IconSun, IconMoon } from './icons';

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
          title={ru?name:en} onClick={()=>onChange({preset:value})}><span/></button>)}
      </div>
    </fieldset>
    <div class="accent-select">
      <label for="o-accent">{ru ? 'Акцент' : 'Accent'}</label>
      <select class="field" id="o-accent" value={settings.accent}
        onChange={e => onChange({accent: e.currentTarget.value as Settings['accent']})}>
        {accents.map(([value, name, en]) => <option value={value} key={value}>{ru ? name : en}</option>)}
      </select>
      {settings.accent === 'custom' && <input type="color" aria-label={ru ? 'Свой цвет' : 'Custom color'}
        value={settings.customAccent} onChange={e => onChange({customAccent: e.currentTarget.value})}/>}
    </div>
  </>;
}
