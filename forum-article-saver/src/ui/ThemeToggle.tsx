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

export function AccentSelect({lang, settings, onChange}: {
  lang: Lang; settings: Settings; onChange: (change: Partial<Settings>) => void;
}) {
  const ru = lang === 'ru';
  return <>
    <div class="accent-select">
      <label for="o-preset">{ru ? 'Палитра' : 'Palette'}</label>
      <select class="field" id="o-preset" value={settings.preset}
        onChange={e => onChange({preset:e.currentTarget.value as Settings['preset']})}>
        {palettes.map(([value,name,en])=><option key={value} value={value}>{ru?name:en}</option>)}
      </select>
    </div>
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
