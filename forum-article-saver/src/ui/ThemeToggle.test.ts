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
      expect(swatches.filter(button => button.getAttribute('aria-pressed') === 'true'))
        .toHaveLength(1);
      await act(async () => { swatches[2]!.click(); });
      expect(onChange).toHaveBeenCalledWith({preset:'slate'});
    } finally { render(null, root); }
  });
});
