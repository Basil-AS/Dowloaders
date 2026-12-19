import {h,render} from 'preact';
import {act} from 'preact/test-utils';
import {describe,it,expect,vi} from 'vitest';
import {HistoryList,filterHistory} from './HistoryList';
import type {HistoryEntry} from '../core/types';
const entries:HistoryEntry[]=[
  {ts:1000,title:'Example article',site:'Example',url:'https://example.test/a',format:'md',filename:'a.md',count:3},
  {ts:2000,title:'Тестовый товар',site:'Ozon',url:'https://example.test/b',format:'json',filename:'b.json',count:1},
];
describe('workspace history',()=>{
  it('filters titles, sites and filenames without mutating the source',()=>{
    expect(filterHistory(entries,' ТЕСТОВЫЙ ','')).toEqual([entries[1]]);
    expect(filterHistory(entries,'a.md','Example')).toEqual([entries[0]]);
    expect(filterHistory(entries,'a.md','Ozon')).toEqual([]);
    expect(entries).toHaveLength(2);
  });
  it('provides local filtering, independent full export and clear actions',async()=>{
    const root=document.createElement('div'),onExport=vi.fn(),onClear=vi.fn();
    render(h(HistoryList,{entries,lang:'ru',onExport,onClear}),root);
    try{
      expect(root.querySelectorAll('li')).toHaveLength(2);
      const input=root.querySelector('input')!;
      await act(async()=>{input.value='товар';input.dispatchEvent(new Event('input',{bubbles:true}));});
      expect(root.querySelectorAll('li')).toHaveLength(1);
      expect(root.querySelector('li')?.textContent).toContain('Тестовый товар');
      await act(async()=>{root.querySelector<HTMLButtonElement>('.btn')!.click();});
      expect(onExport).toHaveBeenCalledTimes(1);expect(onClear).not.toHaveBeenCalled();
      await act(async()=>{root.querySelector<HTMLButtonElement>('.link')!.click();});
      expect(onClear).toHaveBeenCalledTimes(1);
    }finally{render(null,root);}
  });
  it('does not expose malformed or active-content URLs as navigation links',()=>{
    const root=document.createElement('div');
    render(h(HistoryList,{entries:[{...entries[0]!,url:'javascript:void(0)'}],lang:'en',onExport:vi.fn(),onClear:vi.fn()}),root);
    try{expect(root.querySelector('li a')).toBeNull();}finally{render(null,root);}
  });
});
