import {h,render} from 'preact';
import {act} from 'preact/test-utils';
import {describe,it,expect,vi} from 'vitest';
import {AppHeader} from './AppHeader';
describe('shared application header',()=>{
  it('keeps the popup context and provides accessible independent actions',async()=>{
    const root=document.createElement('div'),onTheme=vi.fn(),openSettings=vi.fn();
    render(h(AppHeader,{variant:'popup',lang:'ru',theme:'dark',onTheme,settingsLabel:'Настройки',openSettings},h('div',{class:'where'},'Example site')),root);
    try{
      expect(root.querySelector('header.head .wordmark')?.textContent).toBe('Dowloaders');
      expect(root.querySelector('.where')?.textContent).toBe('Example site');
      await act(async()=>{root.querySelector<HTMLButtonElement>('[aria-label="Переключить тему"]')!.click();});
      expect(onTheme).toHaveBeenCalledWith('light');expect(openSettings).not.toHaveBeenCalled();
      await act(async()=>{root.querySelector<HTMLButtonElement>('[aria-label="Настройки"]')!.click();});
      expect(openSettings).toHaveBeenCalledTimes(1);
    }finally{render(null,root);}
  });
  it('keeps workspace heading, save feedback and theme action without redundant settings navigation',()=>{
    const root=document.createElement('div');
    render(h(AppHeader,{variant:'workspace',lang:'en',theme:'light',onTheme:vi.fn(),subtitle:'Settings',status:h('span',{role:'status'},'Saved')}),root);
    try{
      expect(root.querySelector('header.opt-head h1')?.textContent).toBe('Dowloaders · Settings');
      expect(root.querySelector('[role=status]')?.textContent).toBe('Saved');
      expect(root.querySelectorAll('button')).toHaveLength(1);
      expect(root.querySelector('[aria-label="Change theme"]')).not.toBeNull();
    }finally{render(null,root);}
  });
});
