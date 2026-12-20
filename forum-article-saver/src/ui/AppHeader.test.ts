import {h,render} from 'preact';
import {act} from 'preact/test-utils';
import {describe,it,expect,vi} from 'vitest';
import {AppHeader} from './AppHeader';
describe('shared application header',()=>{
  it('keeps the popup context and provides accessible independent actions',async()=>{
    const root=document.createElement('div'),onTheme=vi.fn(),openSettings=vi.fn();
    render(h(AppHeader,{variant:'popup',lang:'ru',theme:'dark',onTheme,version:'4.0.0',versionName:'4.0.0 (abcdef012345)',settingsLabel:'Настройки',openSettings},h('div',{class:'where'},'Example site')),root);
    try{
      expect(root.querySelector('header.head .wordmark')?.textContent).toBe('Dowloaders');
      expect(root.querySelector('.version-mark')?.textContent).toBe('4.0.0');
      expect(root.querySelector('.version-mark')?.getAttribute('aria-label')).toBe('Версия 4.0.0');
      expect(root.querySelector('.version-mark')?.getAttribute('title')).toBe('4.0.0 (abcdef012345)');
      expect(root.querySelector('.where')?.textContent).toBe('Example site');
      await act(async()=>{root.querySelector<HTMLButtonElement>('[aria-label="Переключить тему"]')!.click();});
      expect(onTheme).toHaveBeenCalledWith('light');expect(openSettings).not.toHaveBeenCalled();
      await act(async()=>{root.querySelector<HTMLButtonElement>('[aria-label="Настройки"]')!.click();});
      expect(openSettings).toHaveBeenCalledTimes(1);
    }finally{render(null,root);}
  });
  it('keeps workspace heading, save feedback, theme and settings actions',async()=>{
    const root=document.createElement('div'),onSettings=vi.fn();
    render(h(AppHeader,{variant:'workspace',lang:'en',theme:'light',onTheme:vi.fn(),onSettings,version:'4.0.1',subtitle:'Settings',status:h('span',{role:'status'},'Saved')}),root);
    try{
      expect(root.querySelector('header.opt-head h1')?.textContent).toBe('Dowloaders · Settings');
      expect(root.querySelector('.version-mark')?.textContent).toBe('4.0.1');
      expect(root.querySelector('[role=status]')?.textContent).toBe('Saved');
      expect(root.querySelectorAll('button')).toHaveLength(2);
      expect(root.querySelector('[aria-label="Change theme"]')).not.toBeNull();
      await act(async()=>{root.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click();});
      expect(onSettings).toHaveBeenCalledTimes(1);
    }finally{render(null,root);}
  });
});

it('shares identity, navigation and theme controls in independent tools without adding a page heading',()=>{
  const root=document.createElement('div'),onTheme=vi.fn();
  render(h(AppHeader,{variant:'utility',lang:'en',theme:'light',onTheme,version:'4.0.0',sectionLabel:'Downloads',links:[{label:'Workspace',href:'options.html#downloads'}]}),root);
  try{
    expect(root.querySelector('.utility-section')?.textContent).toBe('Downloads');
    expect(root.querySelector('.version-mark')?.textContent).toBe('4.0.0');
    expect(root.querySelector('nav a')?.getAttribute('href')).toBe('options.html#downloads');
    expect(root.querySelector('h1')).toBeNull();
    expect(root.querySelector('[aria-label="Change theme"]')).not.toBeNull();
  }finally{render(null,root);}
});

