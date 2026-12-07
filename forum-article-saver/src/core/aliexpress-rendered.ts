import { browser } from 'wxt/browser';
import { aliKind,aliPageKey,type AliFetchResult } from './aliexpress';
import { readRenderedAliTab } from './pipeline';

const helpers=new Set<number>();
export const isAliHelperTab=(id:number)=>helpers.has(id);
const wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const fail=(code:NonNullable<AliFetchResult['diagnostic']>['code'],error:string,blocked=false):AliFetchResult=>({error,blocked,diagnostic:{code}});

/** Ordinary browser navigation. One inactive temporary tab at a time.
 * Never navigate the user's source tab, never activate the helper.
 */
export async function renderAliDocument(sourceTabId:number,value:string,allowed:()=>Promise<boolean>):Promise<AliFetchResult>{
  const key=aliPageKey(value),kind=aliKind(key??undefined);
  if(!key||!kind||kind==='listing')return fail('IDENTITY_MISMATCH','Invalid AliExpress document');
  let id:number|undefined;
  try{
    if(!await allowed())return fail('CANCELLED','AliExpress: сбор остановлен');
    const source=await browser.tabs.get(sourceTabId);
    if(!source.url||!aliKind(source.url))return fail('TAB_UNAVAILABLE','AliExpress: исходная вкладка недоступна');
    const origin=new URL(source.url).origin;
    const canonical=new URL(key);
    const target=new URL(canonical.pathname+canonical.search,origin);
    const tab=await browser.tabs.create({windowId:source.windowId,active:false,url:'about:blank'});
    id=tab.id;
    if(id==null)return fail('TAB_UNAVAILABLE','AliExpress: браузер не открыл вкладку');
    helpers.add(id);
    if(!await allowed())return fail('CANCELLED','AliExpress: сбор остановлен');
    await browser.tabs.update(id,{url:target.href});
    const deadline=Date.now()+22000;
    let last:AliFetchResult|undefined;
    while(Date.now()<deadline){
      if(!await allowed())return fail('CANCELLED','AliExpress: сбор остановлен');
      const current=await browser.tabs.get(id);
      if(current.discarded)return fail('TAB_UNAVAILABLE','AliExpress: браузер выгрузил вкладку');
      if(current.status==='complete'){
        if(current.url&&current.url!=='about:blank'&&(aliPageKey(current.url)!==key||new URL(current.url).origin!==origin))
          return fail('IDENTITY_MISMATCH','AliExpress: перенаправление или проверка доступа',true);
        if(current.url&&current.url!=='about:blank'){
          last=await readRenderedAliTab(id,target.href);
          if(last.blocked||last.diagnostic?.code==='SKU_MISMATCH'||last.diagnostic?.code==='IDENTITY_MISMATCH')return last;
          if(last.capture&&(kind==='store'||last.capture.products[0]?.price!=null))return last;
        }
      }
      await wait(650);
    }
    if(last?.capture)return last;
    return last?{...last,error:'AliExpress: карточка не загрузилась в браузере'}:fail('TAB_UNAVAILABLE','AliExpress: карточка не загрузилась в браузере');
  }catch{return fail('TAB_UNAVAILABLE','AliExpress: не удалось прочитать фоновую вкладку');}
  finally{
    if(id!=null){
      try{const tab=await browser.tabs.get(id);if(!tab.active)await browser.tabs.remove(id);}catch{/* already closed */}
      helpers.delete(id);
    }
  }
}
