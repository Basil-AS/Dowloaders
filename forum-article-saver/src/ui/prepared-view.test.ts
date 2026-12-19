import {it,expect} from 'vitest';
import {PREPARED_PAGE_SIZE,preparedFormat,selectPreparedPage} from './prepared-view';
import type {ExportMeta} from '../core/export-inbox-model';
const make=(n:number,format='md'):ExportMeta=>({id:'fixture-'+n,filename:'Example '+n+'.'+format,at:n,size:100,mime:'text/plain',copyable:true});
it('filters prepared files without changing total capacity accounting',()=>{
  const rows=[make(1,'JSON'),make(2,'md'),make(3,'json')];
  expect(preparedFormat(rows[0]!)).toBe('json');
  expect(selectPreparedPage(rows,' EXAMPLE 1 ','json',1)).toMatchObject({rows:[rows[0]],total:1,bytes:300});
  expect(selectPreparedPage(rows,'','zip',1)).toMatchObject({rows:[],total:0,bytes:300});
  expect(rows).toHaveLength(3);
});
it('limits mounted file readers and clamps the current page after deletion',()=>{
  const rows=Array.from({length:PREPARED_PAGE_SIZE*2+1},(_,i)=>make(i));
  expect(selectPreparedPage(rows,'','',1).rows).toHaveLength(PREPARED_PAGE_SIZE);
  expect(selectPreparedPage(rows,'','',99)).toMatchObject({page:3,pages:3,rows:[rows.at(-1)]});
  expect(selectPreparedPage(rows.slice(0,2),'','',3)).toMatchObject({page:1,pages:1,total:2});
});
