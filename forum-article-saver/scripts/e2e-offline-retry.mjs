import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {cleanup,launch,openPopup} from './harness.mjs';

const url='https://4pda.to/forum/index.php?showtopic=999';
let networkAvailable=true,observedRequests=[];
const post='<table class="ipbtable" data-post="2"><tr><td class="row2" id="ph-2-d2">01.01.24, 10:00</td><td><span class="normalname">Offline fixture</span><a title="Ссылка на это сообщение">2</a></td><td><div class="postcolor">Recovered remote page</div></td></tr></table>';
let ctx;
try{
  ctx=await launch({locale:'ru-RU'});
  ctx.on('request',request=>{if(request.url().includes('4pda.to'))observedRequests.push(request.url());});
  await ctx.route('https://4pda.to/**',async route=>{
    const requestUrl=new URL(route.request().url());
    if(requestUrl.searchParams.has('st')){
      if(!networkAvailable)return route.abort('internetdisconnected');
      return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:`<html><body>${post}</body></html>`});
    }
    return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<html><body><h1 itemprop="name">Offline retry fixture</h1><span class="pagelink-menu">2 страниц</span></body></html>'});
  });
  const {page,pop}=await openPopup(ctx,url);
  assert.match(await page.locator('body').innerText(),/Offline retry fixture/,'The offline test must load its own 4PDA fixture');
  await pop.getByRole('button',{name:/^(Сохранить как|Save as)/}).waitFor();
  await ctx.setOffline(true);
  await pop.waitForFunction(()=>navigator.onLine===false);
  await pop.getByRole('button',{name:/^(Сохранить как|Save as)/}).click();
  const retry=pop.getByRole('button',{name:'Повторить после восстановления сети'});
  await retry.waitFor({timeout:15000});
  await retry.waitFor({state:'visible'});
  assert.equal(await retry.isDisabled(),true,'Network retry stays disabled while offline');
  assert.match(await pop.locator('.status').innerText(),/Нет подключения/);
  assert.ok(await pop.getByRole('link',{name:'Задачи'}).isVisible(),'Local task view remains accessible offline');
  assert.ok(await pop.getByRole('link',{name:'История'}).isVisible(),'Local history remains accessible offline');
  assert.ok(observedRequests.some(request=>new URL(request).searchParams.get('st')==='20'),'The supported 4PDA adapter must request the second page');

  networkAvailable=true;
  await ctx.setOffline(false);
  await pop.waitForFunction(()=>navigator.onLine===true);
  await retry.waitFor({state:'visible'});
  assert.equal(await retry.isDisabled(),false,'Explicit retry becomes available after reconnecting');
  const download=page.waitForEvent('download',{timeout:20000});
  await retry.click();
  const file=await download;
  const body=await fs.readFile(await file.path(),'utf8');
  assert.match(body,/Recovered remote page/,'Retry exports the recovered remote page');
  assert.equal(await pop.locator('.offline-retry').count(),0,'Successful retry clears its retained action');
  console.log('✓ Installed Chromium popup: offline notice, disabled retry, local navigation, explicit online retry and recovered 4PDA export');
}finally{await ctx?.close();cleanup();}
