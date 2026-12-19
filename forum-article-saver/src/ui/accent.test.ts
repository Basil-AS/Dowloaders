import { describe, expect, it, vi } from 'vitest';
import { presets, tones, watchAccent } from './accent';
import { sanitizeSettings } from '../core/settings-model';

function luminance(hex: string) {
  return [.2126,.7152,.0722].reduce((sum, weight, i) => {
    const v = parseInt(hex.slice(1+i*2,3+i*2),16) / 255;
    return sum + weight * (v <= .04045 ? v / 12.92 : ((v+.055)/1.055)**2.4);
  }, 0);
}
function ratio(a: string, b: string) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x,y)+.05) / (Math.min(x,y)+.05);
}

describe('appearance preferences', () => {
  it('uses safe defaults when upgrading settings and importing malformed colors', () => {
    expect(sanitizeSettings({theme:'dark', customAccent:'invalid'})).toMatchObject({
      theme:'dark', accent:'preset', preset:'sage', customAccent:'#426d61'
    });
  });
  it('keeps the preset when switching to an external accent', () => {
    expect(sanitizeSettings({accent:'auto',preset:'slate'})).toMatchObject({accent:'auto',preset:'slate'});
    expect(sanitizeSettings({accent:'lavender' as never})).toMatchObject({accent:'preset',preset:'lavender'});
  });
  it('keeps the preset fills and control borders legible', () => {
    for(const [light,dark] of Object.values(presets)) {
      expect(ratio(light,'#F6F8F6')).toBeGreaterThanOrEqual(4.5);
      expect(ratio(dark,'#E5E8E5')).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio('#77837C','#303234')).toBeGreaterThanOrEqual(3);
    expect(ratio('#858B85','#F8F8F7')).toBeGreaterThanOrEqual(3);
  });
  for (const hex of ['#ffffff','#000000','#ff0000','#00ff00','#0000ff','#ffff00','#00ffff','#ff00ff','#508573','#73767e','#5679a0','#8c73ae','#ac8047']) {
    it('keeps links and button labels legible for ' + hex, () => {
      for (const dark of [true,false]) {
        const [link,hover,action,pressed] = tones(hex,dark);
        for (const fg of [link,hover]) expect(ratio(fg,dark?'#414548':'#e0e0e0')).toBeGreaterThanOrEqual(4.5);
        for (const bg of [action,pressed]) expect(ratio(bg,dark?'#E5E8E5':'#F6F8F6')).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

it('retains the chosen palette without a browser accent and ignores late replies', async () => {
  let reply!: (value: {colors: {tab_line: string}}) => void;
  const delayed = new Promise<{colors: {tab_line: string}}>(resolve => { reply = resolve; });
  vi.stubGlobal('browser', {theme: {getCurrent: () => delayed}});
  const root = document.documentElement;
  const previous = root.style.cssText;
  const stop = watchAccent({theme:'dark', preset:'sand', accent:'browser'});
  try {
    expect(root.style.getPropertyValue('--primary')).toBe('#514B43');
    stop();
    reply({colors:{tab_line:'#FF0000'}});
    await delayed;
    expect(root.style.getPropertyValue('--primary')).toBe('#514B43');
  } finally {
    stop();
    root.style.cssText = previous;
    vi.unstubAllGlobals();
  }
});

it('updates the system theme accent when the operating-system preference changes', () => {
  let dark = false;
  const listeners = new Set<() => void>();
  const media = {
    get matches() { return dark; },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal('matchMedia', () => media);
  const root = document.documentElement;
  const previous = root.style.cssText;
  const stop = watchAccent({theme:'system', preset:'sage', accent:'preset'});
  try {
    expect(root.style.getPropertyValue('--primary')).toBe('#34483E');
    dark = true;
    listeners.forEach(listener => listener());
    expect(root.style.getPropertyValue('--primary')).toBe('#414A45');
    dark = false;
    listeners.forEach(listener => listener());
    expect(root.style.getPropertyValue('--primary')).toBe('#34483E');
  } finally {
    stop();
    expect(listeners.size).toBe(0);
    root.style.cssText = previous;
    vi.unstubAllGlobals();
  }
});
