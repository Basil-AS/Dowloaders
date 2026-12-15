import type { Settings } from '../core/types';

const presets = {
  sage: '#508573', graphite: '#73767e', slate: '#5679a0', lavender: '#8c73ae', sand: '#ac8047',
};
type ThemeAPI = {
  getCurrent?(): Promise<{colors?: Record<string, unknown>}>;
  onUpdated?: {addListener(fn: () => void): void; removeListener(fn: () => void): void};
};

function color(value: unknown): string | undefined {
  if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) return value;
  const rgb = typeof value === 'string'
    ? /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(value)?.slice(1).map(Number) : value;
  if (!Array.isArray(rgb) || rgb.length !== 3 || !rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 255)) return;
  return '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
}

function systemColor() {
  if (!globalThis.CSS?.supports('color', 'AccentColor')) return;
  const probe = document.createElement('span');
  probe.style.color = 'AccentColor';
  probe.hidden = true;
  document.body.append(probe);
  try { return color(getComputedStyle(probe).color); }
  finally { probe.remove(); }
}

// Keep the hue, soften saturation and bound luminance for foreground and CTA use.
export function tones(hex: string, dark: boolean): [string, string, string] {
  const rgb = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
  const mean = (Math.max(...rgb) + Math.min(...rgb)) / 2;
  const tone = (center: number) => '#' + rgb.map(v =>
    Math.round(center + Math.min(30, Math.max(-30, (v - mean) * .78))).toString(16).padStart(2,'0')
  ).join('');
  return dark ? [tone(183), tone(199), tone(168)] : [tone(73), tone(62), tone(83)];
}

export function watchAccent({accent = 'sage', customAccent, theme}: Pick<Settings,'accent'|'customAccent'|'theme'>) {
  const root = document.documentElement;
  const media = matchMedia('(prefers-color-scheme: dark)');
  const api = (globalThis as unknown as {browser?: {theme?: ThemeAPI}}).browser?.theme;
  const useBrowser = accent === 'browser' || accent === 'auto';
  let generation = 0;
  function paint(hex: string) {
    const night = theme === 'dark' || (theme === 'system' && media.matches);
    const [normal, hover, primary] = tones(hex, night);
    root.style.setProperty('--accent', normal);
    root.style.setProperty('--accent-hover', hover);
    root.style.setProperty('--primary', primary);
  }
  function update() {
    const id = ++generation;
    const fallback = accent === 'custom' ? color(customAccent)
      : accent === 'system' || useBrowser ? systemColor() : presets[accent as keyof typeof presets];
    paint(fallback || presets.sage);
    if (!useBrowser || !api?.getCurrent) return;
    void api.getCurrent().then(({colors}) => {
      if (id !== generation || !colors) return;
      const value = color(colors.tab_line) || color(colors.icons_attention) || color(colors.button_background_active);
      if (value) paint(value);
    }).catch(() => { /* Keep the system or preset fallback. */ });
  }
  update();
  media.addEventListener('change', update);
  if (useBrowser) api?.onUpdated?.addListener(update);
  return () => {
    generation++;
    media.removeEventListener('change', update);
    if (useBrowser) api?.onUpdated?.removeListener(update);
  };
}
