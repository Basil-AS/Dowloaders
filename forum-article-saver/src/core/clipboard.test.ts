import { describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import { copyTextToClipboard } from './clipboard';

describe('Android-safe clipboard', () => {
  it('uses the browser clipboard when available', async () => {
    const view=new Window();
    const writeText=vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(view.navigator,'clipboard',{value:{writeText},configurable:true});
    await copyTextToClipboard('Готовый экспорт',view.document as unknown as Document);
    expect(writeText).toHaveBeenCalledWith('Готовый экспорт');
  });
  it('falls back to selecting temporary text when async clipboard is rejected', async () => {
    const view=new Window();
    const doc=view.document as unknown as Document;
    Object.defineProperty(view.navigator,'clipboard',{value:{writeText:vi.fn().mockRejectedValue(new Error('No activation'))},configurable:true});
    const exec=vi.fn(()=>true);
    Object.defineProperty(doc,'execCommand',{value:exec,configurable:true});
    await copyTextToClipboard('Copied',doc);
    expect(exec).toHaveBeenCalledWith('copy');
    expect(doc.querySelector('textarea')).toBeNull();
  });
  it('never leaves hidden text fields after an unavailable clipboard', async () => {
    const view=new Window();
    const doc=view.document as unknown as Document;
    Object.defineProperty(view.navigator,'clipboard',{value:undefined,configurable:true});
    Object.defineProperty(doc,'execCommand',{value:()=>false,configurable:true});
    await expect(copyTextToClipboard('Private',doc)).rejects.toThrow('Clipboard unavailable');
    expect(doc.querySelector('textarea')).toBeNull();
  });
});
