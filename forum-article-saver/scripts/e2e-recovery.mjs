// Real extension reload in installed Chromium; use only synthetic data.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launch,restart,cleanup,optionsUrl,waitForValue} from './harness.mjs';
let ctx=await launch({reloadableExtension:true});
const url=optionsUrl+'#recovery',pause=ms=>new Promise(r=>setTimeout(r,ms));
let page,website;
async function reopen(previousId){
  // runtime.reload can unload the old extension document before the
  // background starts. Reopen using the known unpacked extension ID.
  let lastError;const deadline=Date.now()+4000;
  while(Date.now()<deadline){
    const p=await ctx.newPage();
    try{
      await p.goto(url,{timeout:5000});
      await p.locator('#recovery').waitFor({timeout:5000});
      // A reopened extension page must wake a suspended MV3 worker.
      await p.evaluate(()=>chrome.runtime.sendMessage({type:'fas/recovery-status'}).catch(()=>{}));
      await waitForValue(p,async previousId=>{
        const values=await chrome.storage.local.get(['fasRecoveryRequest','fasRecoveryResult']);
        const result=values.fasRecoveryResult;
        return !values.fasRecoveryRequest&&result?.status==='done'&&result.id!==previousId;
      },previousId,{timeout:8000});
      return p;
    }catch(error){lastError=error;await p.close().catch(()=>{});await pause(500);}
  }
  // Playwright's extension host does not re-enable an unpacked extension after
  // runtime.reload in the same context. Restart Chromium with the same profile;
  // this matches a real browser cold start and keeps extension storage intact.
  ctx=await restart(ctx);
  website=ctx.pages().find(page=>page.url()==='https://example.com/')??await ctx.newPage();
  if(website.url()!=='https://example.com/')await website.goto('https://example.com/');
  const p=await ctx.newPage();await p.goto(url);await p.locator('#recovery').waitFor({timeout:10000});
  await p.evaluate(()=>chrome.runtime.sendMessage({type:'fas/recovery-status'}).catch(()=>{}));
  await waitForValue(p,async previousId=>{
    const values=await chrome.storage.local.get(['fasRecoveryRequest','fasRecoveryResult']);
    const result=values.fasRecoveryResult;
    return !values.fasRecoveryRequest&&result?.status==='done'&&result.id!==previousId;
  },previousId,{timeout:15000});
  return p;
}
const local=(page,keys)=>page.evaluate(keys=>chrome.storage.local.get(keys),keys);
async function perform(button,confirm){
  const before=(await local(page,'fasRecoveryResult')).fasRecoveryResult?.id??'';
  await page.locator('#recovery').getByRole('button',{name:button,exact:true}).click();
  const dialog=page.locator('dialog[open]');
  const previous=page;
  await dialog.getByRole('button',{name:confirm,exact:true}).click().catch(()=>{});
  // Do not close the initiating document before its asynchronous marker
  // write completes. The actual reload must terminate it, not the test.
  page=await reopen(before);
  await previous.close().catch(()=>{});
  await page.locator('#recovery').getByText('Последнее восстановление завершено',{exact:false}).waitFor();
}
try{
  website=await ctx.newPage();await website.goto('https://example.com/');
  page=await ctx.newPage();await page.goto(url);await page.locator('#recovery').waitFor();
  await page.evaluate(async()=>{
    const now=Date.now(),base={id:'fixture',active:true,paused:true,startedAt:new Date(now).toISOString(),stoppedAt:null,products:[],tasks:[],lastError:'TIMEOUT'};
    await chrome.storage.local.set({
      ozonSession:{...base,products:[{sku:'123'}],listingEnabled:true,listingGeneration:2,listingQueue:[{sku:'456',tabId:-1}],listingStats:{attempted:1,added:0,failed:1,queued:1,phase:'paused'}},
      'uaeSession:lavka':{...base,market:'lavka',sourceTabId:-1,sourceUrl:'https://lavka.yandex.ru/search',generation:3,products:[],tasks:[],nextRequestAt:0,consecutiveFailures:0},
      'fastListing:ozon':{id:'fast-fixture',market:'ozon',active:false,paused:false,generation:0,rows:[]},
      ghToken:'fixture-token',history:[{url:'https://example.test/article',title:'Fixture',site:'Fixture',format:'md',ts:now,count:1}],
      'priceBlock:Ozon':now+600000, 'recoveryFixtureKeep':'unrelated'
    });
    await chrome.storage.session.set({fasBans:{'example.test':{until:now+600000,status:429}}});
  });
  // Cancel confirmation must not stage a request or alter persisted data.
  await page.locator('#recovery').getByRole('button',{name:'Сбросить локальные данные',exact:true}).click();
  await page.locator('dialog[open]').getByRole('button',{name:'Отмена',exact:true}).click();
  assert.equal((await local(page,'fasRecoveryRequest')).fasRecoveryRequest,undefined);
  await perform('Восстановить без потери данных','Восстановить');
  let s=await local(page,['ozonSession','uaeSession:lavka','fastListing:ozon','ghToken','history','priceBlock:Ozon','recoveryFixtureKeep']);
  assert.equal(s.ozonSession.active,false);assert.equal(s.ozonSession.listingGeneration,3);assert.equal(s.ozonSession.products.length,1);assert.equal(s.ozonSession.listingQueue.length,1);
  assert.equal(s['uaeSession:lavka'].active,false);assert.equal(s['uaeSession:lavka'].generation,4);
  assert.equal(s.ghToken,'fixture-token');assert.equal(s.history.length,1);assert.equal(s.recoveryFixtureKeep,'unrelated');assert.ok(s['priceBlock:Ozon']>Date.now());
  assert.equal(website.isClosed(),false);assert.equal(website.url(),'https://example.com/');
  assert.ok((await page.evaluate(()=>chrome.storage.session.get('fasBans'))).fasBans['example.test'].until>Date.now());
  // A deliberately malformed session cannot be cleared with the usual stop
  // logic; the recovery path must not inspect its broken product arrays.
  await page.evaluate(()=>chrome.storage.local.set({ozonSession:'malformed'}));
  await page.locator('#recovery-market').selectOption('ozon');
  await perform('Сбросить запись','Удалить и перезапустить');
  s=await local(page,['ozonSession','fastListing:ozon','uaeSession:lavka','history','ghToken','priceBlock:Ozon']);
  assert.equal(s.ozonSession,undefined);assert.equal(s['fastListing:ozon'],undefined);assert.ok(s['uaeSession:lavka']);assert.equal(s.history.length,1);
  assert.equal(s.ghToken,'fixture-token');assert.ok(s['priceBlock:Ozon']>Date.now());
  // Seed the actual extension inbox and page-cache databases in this origin.
  await page.evaluate(async()=>{
    const open=(name,setup)=>new Promise((resolve,reject)=>{
      const r=indexedDB.open(name,1);r.onupgradeneeded=()=>setup(r.result);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    const inbox=await open('fas-export-inbox',db=>{db.createObjectStore('files',{keyPath:'id'});db.createObjectStore('meta',{keyPath:'id'});});
    await new Promise((resolve,reject)=>{
      const tx=inbox.transaction(['files','meta'],'readwrite');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
      tx.objectStore('files').put({id:'fixture',blob:new Blob(['fixture'])});tx.objectStore('meta').put({id:'fixture',filename:'fixture.md',at:Date.now(),size:7});
    });inbox.close();
    const cache=await open('fas-page-cache',db=>{db.createObjectStore('pages',{keyPath:'key'});db.createObjectStore('meta',{keyPath:'key'}).createIndex('scope','scope');db.createObjectStore('usage');});
    await new Promise((resolve,reject)=>{
      const tx=cache.transaction(['pages','meta','usage'],'readwrite');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
      tx.objectStore('pages').put({key:'fixture',html:'fixture'});tx.objectStore('usage').put(7,'bytes');
    });cache.close();
    await chrome.storage.local.set({'priceWatch:fixture':{invalid:true},fasDiagnosticLog:[{at:Date.now(),site:'Extension',stage:'control',code:'OK'}]});
  });
  await page.goto(optionsUrl+'#data');await page.locator('#data').waitFor();
  await page.locator('#data').getByRole('button',{name:'Создать резервную копию',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Проверена копия:'}).waitFor();
  const backupDownload=page.waitForEvent('download');backupDownload.catch(()=>{});
  await page.locator('#data').getByRole('link',{name:'Сохранить копию',exact:true}).click();
  const backupFile=await backupDownload,backupBytes=await readFile(await backupFile.path());
  assert.match(backupFile.suggestedFilename(),/^dowloaders-4\.0-backup-\d{8}T\d{6}Z\.json$/);
  const snapshot=JSON.parse(backupBytes.toString('utf8'));
  assert.equal(snapshot.manifest.format,'dowloaders-indexeddb-snapshot');
  assert.equal(snapshot.manifest.totalEncodedBytes,backupBytes.byteLength);
  assert.ok(snapshot.databases.some(db=>db.name==='fas-export-inbox'&&db.stores.some(store=>store.name==='files'&&JSON.stringify(store.records).includes('Zml4dHVyZQ=='))));
  const beforeResetCounts=snapshot.databases.map(db=>[db.name,db.stores.map(store=>[store.name,store.count])]);
  await page.goto(url);await page.locator('#recovery').waitFor();
  await perform('Сбросить локальные данные','Удалить локальные данные');
  s=await local(page,['uaeSession:lavka','priceWatch:fixture','history','ghToken','priceBlock:Ozon','recoveryFixtureKeep']);
  for(const key of ['uaeSession:lavka','priceWatch:fixture','history'])assert.equal(s[key],undefined);
  assert.equal(s.ghToken,'fixture-token');assert.equal(s.recoveryFixtureKeep,'unrelated');assert.ok(s['priceBlock:Ozon']>Date.now());
  const empty=await page.evaluate(async()=>{
    const count=(name,store)=>new Promise((resolve,reject)=>{
      const r=indexedDB.open(name,1);
      r.onupgradeneeded=()=>{r.transaction.abort();resolve(0);};
      r.onerror=()=>reject(r.error);
      r.onsuccess=()=>{const db=r.result,tx=db.transaction(store,'readonly'),q=tx.objectStore(store).count();q.onsuccess=()=>{resolve(q.result);db.close();};q.onerror=()=>reject(q.error);};
    });
    return [await count('fas-export-inbox','meta'),await count('fas-page-cache','pages')];
  });
  assert.deepEqual(empty,[0,0]);assert.equal(website.isClosed(),false);
  assert.deepEqual(JSON.parse(backupBytes.toString('utf8')).databases.map(db=>[db.name,db.stores.map(store=>[store.name,store.count])]),beforeResetCounts,'the downloaded snapshot remains valid after source data is cleared');
  // Real browser IndexedDB restore round-trip via Settings -> Data Import UI.
  await page.goto(optionsUrl+'#data');await page.locator('#data').waitFor();
  await page.getByLabel('Выбрать файл резервной копии').setInputFiles({name:backupFile.suggestedFilename(),mimeType:'application/json',buffer:backupBytes});
  await page.getByRole('status').filter({hasText:'Архив проверен:'}).waitFor();
  await page.locator('#data').getByRole('button',{name:'Восстановить данные',exact:true}).click();
  await page.locator('dialog[open]').getByRole('button',{name:'Восстановить',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Восстановлено баз:'}).waitFor();
  const restored=await page.evaluate(async()=>{
    const count=(name,store)=>new Promise((resolve,reject)=>{
      const r=indexedDB.open(name,1);
      r.onupgradeneeded=()=>{r.transaction.abort();resolve(0);};
      r.onerror=()=>reject(r.error);
      r.onsuccess=()=>{const db=r.result,tx=db.transaction(store,'readonly'),q=tx.objectStore(store).count();q.onsuccess=()=>{resolve(q.result);db.close();};q.onerror=()=>reject(q.error);};
    });
    return [await count('fas-export-inbox','meta'),await count('fas-page-cache','pages')];
  });
  assert.deepEqual(restored,[1,1],'both IndexedDB databases must be restored with their original records');
  console.log('PASS recovery confirmation, cold reload, preserved queues and cooldowns, scoped malformed state deletion, local data reset and verified IndexedDB restore round-trip');
}finally{await ctx.close();cleanup();}
