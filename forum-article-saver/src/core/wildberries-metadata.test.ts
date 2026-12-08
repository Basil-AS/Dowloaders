import { expect,it,vi } from 'vitest';
import { wbMetadataUrl,mergeWbMetadata,fetchWbMetadata } from './wildberries-metadata';
import type { WbProduct } from './wildberries';
const id='2066921922';
const p={id,title:'Fixture',imageUrls:['https://basket-55.wbbasket.ru/vol20669/part2066921/'+id+'/images/big/1.webp'],description:null,characteristics:[{name:'Модель',values:['From page']}],detailsLevel:'summary'} as WbProduct;
const raw=JSON.stringify({nm_id:Number(id),description:'Description from public metadata',options:[{name:'Вес с упаковкой, г',value:'750'},{name:'Модель',value:'Old'}],grouped_options:[{group_name:'General',options:[{name:'Материал',value:'Glass'}]}],privateField:'not exported'});
it('derives only the observed matching public image origin and rejects lookalikes',()=>{
  expect(wbMetadataUrl(p)).toBe('https://basket-55.wbbasket.ru/vol20669/part2066921/'+id+'/info/ru/card.json');
  expect(wbMetadataUrl({...p,imageUrls:['https://basket-55.wbbasket.ru.evil.test/vol20669/part2066921/'+id+'/images/big/1.webp']})).toBeNull();
  expect(wbMetadataUrl({...p,id:'99999'})).toBeNull();
});
it('merges whitelisted metadata and requires matching article ID',async()=>{
  const read=vi.fn<typeof fetch>(async()=>new Response(raw));
  const result=await fetchWbMetadata(p,read);
  expect(read).toHaveBeenCalledWith(wbMetadataUrl(p),expect.objectContaining({credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'}));
  expect(result).toMatchObject({description:'Description from public metadata',metadataSource:'cdn',characteristics:[{name:'Модель',values:['From page']},{name:'Вес с упаковкой, г',values:['750']},{name:'Материал',values:['Glass']}]});
  expect(JSON.stringify(result)).not.toContain('privateField');
  expect(mergeWbMetadata(p,raw.replace(id,'123456'))).toBeNull();
  expect(await fetchWbMetadata(p,async()=>new Response('',{status:403}))).toBeNull();
});
