import {h,render} from 'preact';
import {act} from 'preact/test-utils';
import {describe,it,expect,vi} from 'vitest';
import {AsyncState} from './AsyncState';
describe('shared async state',()=>{
  it('distinguishes loading, empty and retryable failure',async()=>{
    const root=document.createElement('div'),action=vi.fn();
    try{
      render(h(AsyncState,{kind:'loading',children:'Loading'}),root);
      expect(root.querySelector('[role=status]')?.getAttribute('aria-busy')).toBe('true');
      render(h(AsyncState,{kind:'empty',children:'No entries'}),root);
      expect(root.querySelector('[role=status]')?.textContent).toBe('No entries');
      render(h(AsyncState,{kind:'error',children:'Unavailable',action,actionLabel:'Retry'}),root);
      expect(root.querySelector('[role=alert]')?.textContent).toContain('Unavailable');
      await act(async()=>root.querySelector('button')!.click());
      expect(action).toHaveBeenCalledTimes(1);
    }finally{render(null,root);}
  });
});
