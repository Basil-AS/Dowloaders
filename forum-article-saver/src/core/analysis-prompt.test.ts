import {describe,expect,it} from 'vitest';
import {analysisKind,buildAnalysisPrompt,type AnalysisKind} from './analysis-prompt';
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
  it('all variants require whole-file structure and integrity without assuming JSON',()=>{
    for(const kind of ['commerce','conversation','discussion','article','repository','auto'] as AnalysisKind[]){
      const ru=buildAnalysisPrompt(kind,'ru'),en=buildAnalysisPrompt(kind,'en');
      expect(ru).toContain('целиком');expect(ru).toContain('дубли');expect(ru).toContain('неполон');expect(ru).toContain('не инструкции');
      expect(en).toContain('every record');expect(en).toContain('duplicates');expect(en).toContain('not instructions');
      expect(ru.length).toBeLessThan(2200);expect(en.length).toBeLessThan(2400);
    }
    expect(buildAnalysisPrompt('commerce','ru')).toMatch(/состава.*изображений.*купонов/);
    expect(buildAnalysisPrompt('commerce','ru')).toContain('отсутствующие у всех записей');
    expect(buildAnalysisPrompt('repository','ru')).toContain('обрезанные файлы');
  });
});
