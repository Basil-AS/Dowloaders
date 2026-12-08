import { expect,it } from 'vitest';
import {diagnosticSeverity,diagnosticLine,filterDiagnostics} from './diagnostic-view';
import type {DiagnosticEvent} from './diagnostics';
it('isolates tab and task logs, formats readable messages and differentiates errors',()=>{
  const a:DiagnosticEvent={at:0,site:'4PDA',stage:'download',code:'NO_POSTS',page:130,done:129,total:200,tabId:4,taskId:'m123abcd-123-456'};
  const b:DiagnosticEvent={at:1,site:'Ozon',stage:'control',code:'OK',tabId:5,command:'stop'};
  expect(diagnosticSeverity(a)).toBe('error');expect(diagnosticSeverity(b)).toBe('success');
  expect(diagnosticSeverity({...a,code:'PAUSED'})).toBe('warning');
  expect(filterDiagnostics([a,b],{site:'',severity:'error',tab:'4',task:a.taskId!})).toEqual([a]);
  expect(diagnosticLine(a,true)).toContain('Не найдены сообщения в HTML (NO_POSTS)');
  expect(diagnosticLine(a,true)).toContain('стр. 130 · 129/200');
});
