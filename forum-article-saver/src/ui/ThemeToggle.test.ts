import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../core/settings-model';
import { AccentSelect } from './ThemeToggle';

describe('palette picker', () => {
  it('exposes all five named palettes and persists a selected swatch', async () => {
    const root = document.createElement('div');
    const onChange = vi.fn();
    render(h(AccentSelect, {lang:'en', settings:DEFAULT_SETTINGS, onChange}), root);
    try {
      const swatches = [...root.querySelectorAll<HTMLButtonElement>('.palette-swatch')];
      expect(swatches.map(button => button.getAttribute('aria-label')))
        .toEqual(['Sage','Graphite','Slate','Lavender','Sand']);
      expect(root.querySelector('#o-custom-accent')).not.toBeNull();
      expect(swatches.filter(button => button.getAttribute('aria-pressed') === 'true'))
        .toHaveLength(1);
      await act(async () => { swatches[2]!.click(); });
      expect(onChange).toHaveBeenCalledWith({preset:'slate'});
    } finally { render(null, root); }
  });

  it('shows localized palette names and a keyboard-focusable custom color field', async () => {
    const root = document.createElement('div');
    const onChange = vi.fn();
    render(h(AccentSelect, {lang:'ru', settings:{...DEFAULT_SETTINGS, accent:'custom'}, onChange}), root);
    try {
      expect([...root.querySelectorAll('.palette-name')].map(node=>node.textContent))
        .toEqual(['Шалфей','Графит','Сланец','Лаванда','Песок']);
      const color = root.querySelector<HTMLInputElement>('#o-custom-accent');
      expect(color?.value).toBe(DEFAULT_SETTINGS.customAccent);
      expect(root.querySelector('.custom-accent-field')?.textContent).toContain((DEFAULT_SETTINGS.customAccent ?? '#426d61').toUpperCase());
      await act(async () => {
        Object.defineProperty(color!, 'value', {configurable:true, value:'#123456'});
        color!.dispatchEvent(new Event('input', {bubbles:true}));
      });
      expect(onChange).toHaveBeenCalledWith({customAccent:'#123456'});
    } finally { render(null, root); }
  });
});

