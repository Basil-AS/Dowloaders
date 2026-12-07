import { expect,it } from 'vitest';
import { beginWork,listWork,withWork } from './active-work';
it('keeps independent marketplace operations and cleans up success and failure',async()=>{
  const ozon={site:'Ozon' as const,tabId:1,kind:'product' as const,item:'3101'};
  const ali={site:'AliExpress' as const,tabId:2,kind:'product' as const,item:'55500001'};
  const finish=beginWork(ozon);
  const same=beginWork({...ozon,item:'3102'});
  let release!:()=>void;
  const pending=withWork(ali,()=>new Promise<void>(r=>{release=r;}));
  expect(listWork().map(x=>x.item)).toEqual(['3101','3102','55500001']);
  finish();finish();
  expect(listWork().map(x=>x.item)).toEqual(['3102','55500001']);
  release();await pending;
  expect(listWork().map(x=>x.item)).toEqual(['3102']);
  await expect(withWork(ali,async()=>{throw Error('blocked');})).rejects.toThrow('blocked');
  same();expect(listWork()).toEqual([]);
});
