import {h,render} from 'preact';
import {act} from 'preact/test-utils';
import {expect,it,vi} from 'vitest';
import {CollectionRecordingStrip} from './CollectionRecordingStrip';

it('shows localized live collection counts and independent pause/stop actions',async()=>{
  const root=document.createElement('div'),onToggle=vi.fn(),onStop=vi.fn();
  render(h(CollectionRecordingStrip,{lang:'ru',items:24,queued:3,paused:false,busy:false,onToggle,onStop}),root);
  try{
    expect(root.querySelector('[role=status]')?.textContent).toContain('24 товара · 3 в очереди');
    await act(async()=>root.querySelector<HTMLButtonElement>('[aria-label="Пауза записи"]')!.click());
    await act(async()=>root.querySelector<HTMLButtonElement>('[aria-label="Стоп и скачать"]')!.click());
    expect(onToggle).toHaveBeenCalledTimes(1);expect(onStop).toHaveBeenCalledTimes(1);
    render(h(CollectionRecordingStrip,{lang:'en',items:1,queued:0,paused:true,busy:false,onToggle,onStop}),root);
    expect(root.querySelector('[role=status]')?.textContent).toContain('1 product · 0 queued');
    expect(root.querySelector('[aria-label="Resume collection"]')).not.toBeNull();
  }finally{render(null,root);}
});

it('disables controls while a command is being processed',()=>{
  const root=document.createElement('div');
  render(h(CollectionRecordingStrip,{lang:'en',items:0,queued:0,paused:false,busy:true,onToggle:vi.fn(),onStop:vi.fn()}),root);
  try{expect([...root.querySelectorAll('button')].every(button=>button.disabled)).toBe(true);}finally{render(null,root);}
});
