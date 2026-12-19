import {h,render} from 'preact';
import {act} from 'preact/test-utils';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {copyTextToClipboard} from '../core/clipboard';
import {buildAnalysisPrompt} from '../core/analysis-prompt';
import {AnalysisPromptButton,PromptLanguageSelect,PromptPreview} from './AnalysisPromptButton';

vi.mock('../core/clipboard',()=>({copyTextToClipboard:vi.fn(async()=>{})}));

describe('prompt language',()=>{
  beforeEach(()=>vi.clearAllMocks());

  it('lets the user select Russian or English without changing the UI language',async()=>{
    const root=document.createElement('div'),onChange=vi.fn();
    try{
      render(h(PromptLanguageSelect,{lang:'ru',value:'ru',onChange}),root);
      const select=root.querySelector('select')!;
      expect(select.getAttribute('aria-label')).toBe('Язык');
      select.value='en';
      await act(async()=>{select.dispatchEvent(new Event('change',{bubbles:true}));});
      expect(onChange).toHaveBeenCalledWith('en');
      expect(root.textContent).toContain('Язык');
    }finally{render(null,root);}
  });

  it('previews the selected prompt language while keeping helper text in the UI language',()=>{
    const root=document.createElement('div');
    try{
      render(h(PromptPreview,{kind:'article',lang:'ru',promptLang:'en',format:'md'}),root);
      expect(root.querySelector('textarea')?.value).toBe(buildAnalysisPrompt('article','en','md'));
      expect(root.textContent).toContain('Копируется только инструкция');
    }finally{render(null,root);}
  });

  it('copies the selected language but keeps the button label in the UI language',async()=>{
    const root=document.createElement('div');
    try{
      render(h(AnalysisPromptButton,{kind:'article',lang:'ru',promptLang:'en',format:'md',previewButton:false}),root);
      const button=root.querySelector('button')!;
      expect(button.getAttribute('aria-label')).toBe('Копировать промпт для ИИ');
      await act(async()=>{button.click();await Promise.resolve();await Promise.resolve();});
      expect(vi.mocked(copyTextToClipboard)).toHaveBeenCalledWith(buildAnalysisPrompt('article','en','md'));
    }finally{render(null,root);}
  });
});
