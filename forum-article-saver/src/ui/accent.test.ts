import { describe, expect, it } from 'vitest';
import { tones } from './accent';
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
      theme:'dark', accent:'sage', customAccent:'#426d61'
    });
  });
  for (const hex of ['#ffffff','#000000','#ff0000','#00ff00','#0000ff','#ffff00','#00ffff','#ff00ff','#508573','#73767e','#5679a0','#8c73ae','#ac8047']) {
    it('keeps links and button labels legible for ' + hex, () => {
      for (const dark of [true,false]) {
        const [link,hover,action] = tones(hex,dark);
        for (const fg of [link,hover]) expect(ratio(fg,dark?'#2b2e31':'#f6f7f5')).toBeGreaterThanOrEqual(4.5);
        for (const bg of [action,hover]) expect(ratio(bg,dark?'#1c2320':'#ffffff')).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
