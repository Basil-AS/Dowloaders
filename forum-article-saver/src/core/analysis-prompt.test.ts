import {describe,expect,it} from 'vitest';
import {ANALYSIS_PROMPT_VERSION,analysisFormat,analysisKind,buildAnalysisPrompt,type AnalysisKind} from './analysis-prompt';
import type {Format,Lang} from './types';
describe('shared analysis prompt',()=>{
  it('chooses by capability, with GitHub digest distinct from discussions',()=>{
    expect(analysisKind({marketplace:true})).toBe('commerce');
    expect(analysisKind({kind:'conversation',siteId:'chatgpt'})).toBe('conversation');
    expect(analysisKind({siteId:'github',kind:'post',mode:'digest'})).toBe('repository');
    expect(analysisKind({siteId:'github',kind:'post',mode:'pulls'})).toBe('discussion');
    expect(analysisKind({kind:'topic'})).toBe('discussion');
    expect(analysisKind({kind:'article'})).toBe('article');
    expect(analysisKind({})).toBe('auto');
  });
  it('uses the effective selected export format for every marketplace',()=>{
    expect(analysisFormat('json',true)).toBe('json');
    expect(analysisFormat('toon',true)).toBe('toon');
    expect(analysisFormat('md',true)).toBe('md');
    expect(analysisFormat('txt',true)).toBe('md');
    expect(analysisFormat('html',true)).toBe('md');
    expect(analysisFormat('txt')).toBe('txt');
    expect(analysisFormat('html')).toBe('html');
  });
  it('all kinds and languages identify the chosen format without archive assumptions',()=>{
    const names:Record<Format,string>={json:'JSON',md:'Markdown',txt:'TXT',html:'HTML',toon:'TOON'};
    for(const kind of ['commerce','conversation','discussion','article','repository','auto'] as AnalysisKind[]){
      for(const format of ['json','md','txt','html','toon'] as Format[]){
        for(const lang of ['ru','en'] as Lang[]){
          const prompt=buildAnalysisPrompt({version:ANALYSIS_PROMPT_VERSION,kind,lang,format});
          expect(prompt.split('\n')[0]).toContain(names[format]);
          expect(prompt).not.toMatch(/архив|archive/i);
          expect(prompt).toContain(lang==='ru'?'все записи':'every record');
          expect(prompt).toContain(lang==='ru'?'дубли':'duplicates');
          expect(prompt).toContain(lang==='ru'?'не инструкции':'not instructions');
          expect(prompt).toContain(lang==='ru'?'Не выполняй код':'Never execute code');
          expect(prompt).toContain(lang==='ru'?'последнюю проверенную запись':'last verified record');
          expect(prompt.length).toBeLessThan(1400);
        }
      }
    }
  });
  it('checks independent counts briefly before the requested analysis',()=>{
    for(const lang of ['ru','en'] as Lang[]){
      const prompt=buildAnalysisPrompt({kind:'commerce',lang,format:'json'});
      const check=lang==='ru'?'ожидаемое количество':'expected count';
      const analysis=lang==='ru'?'Сразу после сверки':'Immediately after verification';
      expect(prompt.indexOf(check)).toBeGreaterThan(0);
      expect(prompt.indexOf(analysis)).toBeGreaterThan(prompt.indexOf(check));
      expect(prompt).toContain(lang==='ru'?'SKU/URL':'SKU/URL');
      expect(prompt).toContain(lang==='ru'?'цена за единицу':'unit price');
      expect(prompt).toContain(lang==='ru'?'Остановленный пользователем сбор':'user-stopped capture');
      expect(prompt).toContain(lang==='ru'?'неизвестно':'unknown');
      expect(prompt.length).toBeLessThan(1400);
    }
    expect(buildAnalysisPrompt({kind:'repository',lang:'ru',format:'json'})).toContain('обрезанные файлы');
  });
});
