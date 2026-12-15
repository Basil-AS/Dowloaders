// Installed extension: synthetic prepared files, bounded readers, navigation and deletion.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launch,cleanup,optionsUrl,waitForValue} from './harness.mjs';
const ctx=await launch();
try{
  const page=await ctx.newPage(),url=new URL('files.html',optionsUrl).href;
  await page.goto(url);
  await page.getByText('Нет готовых файлов',{exact:true}).waitFor();
  // Populate only synthetic IndexedDB fixtures; use a second extension page
  // to exercise a committed cross-tab notification without personal files.
  const source=await ctx.newPage();await source.goto(url);
  await source.getByText('Нет готовых файлов',{exact:true}).waitFor();
  await source.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('fas-export-inbox',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    const tx=db.transaction(['meta','files'],'readwrite'),done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
    for(let i=0;i<6;i++){
      const data='fixture '+i,blob=new Blob([data],{type:'text/plain'}),meta={id:'fixture-'+i,filename:'Example '+i+(i===5?'.json':'.md'),at:1700000000000+i,size:blob.size,mime:'text/plain',copyable:true};
      tx.objectStore('meta').put(meta);tx.objectStore('files').put({...meta,blob});
    }
    await done;db.close();
    const channel=new BroadcastChannel('fas-prepared-change-v1');channel.postMessage('changed');channel.close();
  });
  const rows=page.locator('.prepared-item');
  await waitForValue(page,()=>document.querySelectorAll('.prepared-item').length===4&&document.querySelector('.prepared-capacity')?.textContent.includes('6 / 12'));
  await page.getByRole('button',{name:'Далее',exact:true}).click();
  await waitForValue(page,()=>document.querySelectorAll('.prepared-item').length===2);
  await page.getByRole('combobox',{name:'Формат файла'}).selectOption('json');
  await waitForValue(page,()=>document.querySelectorAll('.prepared-item').length===1&&document.querySelector('.prepared-item h2')?.textContent==='Example 5.json');
  const link=rows.first().locator('a[download]');
  await link.waitFor();
  const downloading=page.waitForEvent('download');downloading.catch(()=>{});await link.click();
  const download=await downloading;
  assert.equal(download.suggestedFilename(),'Example 5.json');assert.equal(await readFile(await download.path(),'utf8'),'fixture 5');
  await page.getByRole('button',{name:'Удалить',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Отмена',exact:true}).click();
  assert.equal(await rows.count(),1);
  await page.getByRole('button',{name:'Удалить',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).count().then(async n=>{
    if(n)await page.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();
    else await page.locator('dialog .primary, dialog .danger').first().click();
  });
  await page.getByText('Ничего не найдено',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Сбросить фильтры'}).click();
  await waitForValue(page,()=>document.querySelectorAll('.prepared-item').length===4&&document.querySelector('.prepared-capacity')?.textContent.includes('5 / 12'));
  await source.close();
  console.log('Prepared files: cross-tab refresh, page bound, format filter, original bytes and confirmed deletion');
}finally{await ctx.close();cleanup();}
