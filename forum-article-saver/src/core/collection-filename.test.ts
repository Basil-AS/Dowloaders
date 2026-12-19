import { expect, it } from 'vitest';
import { collectionFilename, createCollectionNaming, type ExportItem } from './collection-filename';
const filename = (items:ExportItem[],format:'md'|'json',ru:boolean,startedAt?:string,sellers?:{name:string}[]) =>
  collectionFilename({site:'Ozon',items,startedAt,sellers},format,ru);

const item = {title:'Утюг / мини',id:'123456',categories:['Техника','Утюги']};
it('keeps the product name and SKU with a safe extension',()=>{
  expect(filename([item],'md',true)).toBe('Ozon - Утюг - мини - 123456.md');
  const name=filename([{...item,title:'🔎'.repeat(200)}],'json',true);
  expect(new TextEncoder().encode(name).length).toBeLessThan(240);
  expect(name).toMatch(/123456\.json$/);
});
it('uses the deepest shared category and retains the recording timestamp',()=>{
  expect(filename([item,item],'json',true,'2026-01-02T03:04:05.000Z')).toBe('Ozon - Утюги - 2 - 2026-01-02T03-04-05.json');
  expect(filename([item,{...item,categories:['Техника','Чайники']}],'md',true)).toBe('Ozon - Техника - 2.md');
});
it('labels mixed collections and store-only exports',()=>{
  expect(filename([item,{...item,categories:['Книги']}],'md',true)).toContain('Утюги + Книги');
  expect(filename([],'json',true,undefined,[{name:'Магазин'}])).toBe('Ozon - Магазин - 1.json');
});
it('names exports for a new provider without site-specific branches',()=>{
  const name=collectionFilename({site:'Example',items:[{title:'Планшет',id:'123'}]},'csv',false);
  expect(name).toBe('Example - Планшет - 123.csv');
});

it('keeps bounded category and seller naming across streamed pages',()=>{
  const naming=createCollectionNaming('Example','2026-01-02T03:04:05Z');
  for(const value of [
    {...item,categories:['A','B','C']},{...item,categories:['A','B','D']},{...item,categories:['A','B']},
  ])naming.addItem(value);
  expect(naming.finish('md',false)).toBe('Example - B - 3 - 2026-01-02T03-04-05.md');
  naming.addItem({...item,categories:['Z']});
  expect(naming.finish('json',true)).toBe('Example - C + D - 4 - 2026-01-02T03-04-05.json');
  const sellers=createCollectionNaming('Example');
  for(const name of [null,'Shop','Shop','Other'])sellers.addSeller({name});
  expect(sellers.finish('json',false)).toBe('Example - Shop + Shop - 4.json');
});
