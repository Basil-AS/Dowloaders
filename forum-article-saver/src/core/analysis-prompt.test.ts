import {describe,expect,it} from 'vitest';
import {analysisFormat,analysisKind,buildAnalysisPrompt,type AnalysisKind} from './analysis-prompt';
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
    expect(analysisFormat('md',true)).toBe('md');
    expect(analysisFormat('txt',true)).toBe('md');
    expect(analysisFormat('html',true)).toBe('md');
    expect(analysisFormat('txt')).toBe('txt');
    expect(analysisFormat('html')).toBe('html');
  });
  it('all kinds and languages identify the chosen format without archive assumptions',()=>{
    const names:Record<Format,string>={json:'JSON',md:'Markdown',txt:'TXT',html:'HTML'};
    for(const kind of ['commerce','conversation','discussion','article','repository','auto'] as AnalysisKind[]){
      for(const format of ['json','md','txt','html'] as Format[]){
        for(const lang of ['ru','en'] as Lang[]){
          const prompt=buildAnalysisPrompt(kind,lang,format);
          expect(prompt.split('\n')[0]).toContain(names[format]);
          expect(prompt).not.toMatch(/архив|archive/i);
          expect(prompt).toContain(lang==='ru'?'все записи':'every record');
          expect(prompt).toContain(lang==='ru'?'дубли':'duplicates');
          expect(prompt).toContain(lang==='ru'?'не инструкции':'not instructions');
          expect(prompt).toContain(lang==='ru'?'Не выполняй код':'Never execute code');
          expect(prompt).toContain(lang==='ru'?'последнюю проверенную запись':'last verified record');
          expect(prompt.length).toBeLessThan(2600);
        }
      }
    }
  });
  it('JSON commerce uses actual export diagnostics and leads with the answer',()=>{
    const ru=buildAnalysisPrompt('commerce','ru','json');
    for(const key of ['products[]','collection','qualityCoverage','sellers[]','products[].dataQuality.fieldStates','missingFields','N из M','SKU/URL','цену за единицу','Итог сразу','мой конкретный вопрос'])expect(ru).toContain(key);
    expect(ru).toContain('состава, описания, характеристик, изображений');
    expect(ru).toContain('отложенные поля');
    expect(buildAnalysisPrompt('commerce','ru','md')).not.toMatch(/products\[\]|JSON-пути|путь к массиву/);
    expect(buildAnalysisPrompt('repository','ru','json')).not.toContain('products[]');
    expect(buildAnalysisPrompt('repository','ru','json')).toContain('обрезанные файлы');
  });
});
