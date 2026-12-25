import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launch, cleanup, openPopup } from './harness.mjs';
import { fixtureApk } from '../src/stores/rustore-fixture.mjs';
import {playField as field} from '../src/stores/play-fixture.mjs';

const ctx = await launch();
ctx.setDefaultTimeout(15000);
const id = 'com.example.app';
const base = Buffer.from(await (await fixtureApk()).arrayBuffer());
const split = Buffer.from(await (await fixtureApk('config.arm64_v8a')).arrayBuffer());
const urls = [base, split].map((body, i) => ({ url: 'https://static.rustore.ru/' + i, size: body.length }));
const calls = [];
try {
  await ctx.route('https://*.rustore.ru/**', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'www.rustore.ru') return route.fulfill({ contentType: 'text/html', body: '<main>App</main>' });
    calls.push(url.href);
    if (url.hostname === 'static.rustore.ru') return route.fulfill({ body: url.pathname === '/0' ? base : split });
    const body = url.pathname.endsWith('/' + id)
      ? { appId: 10, packageName: id, versionCode: 123 }
      : { downloadUrls: urls, versionCode: 123 };
    return route.fulfill({ json: { code: 'OK', body } });
  });
  const apk = 'https://cdn.dbankcdn.com/files/app.apk';
  const detail = { appid: 'C123', packageName: id, versionName: '1.0', versionCode: 123, url: apk, size: base.length };
  let huaweiCalls = 0, cdnCalls = 0;
  await ctx.route('https://*.dbankcloud.com/**', route => {
    huaweiCalls++;
    const method = new URLSearchParams(route.request().postData()).get('method');
    if (method === 'client.front2') return route.fulfill({ json: { sign: 'test', serviceZone: 'DE' } });
    if (method === 'client.appDetailById') return route.fulfill({ json: { rtnCode: 0, detailInfo: [detail] } });
    return route.abort();
  });
  await ctx.route(apk, route => {
    cdnCalls++;
    return route.fulfill({ body: base });
  });
  // Actual FDFE decoding and package transport against synthetic responses.
  // Never send a live Aurora request or a genuine account token.
  const playCdn='https://play.googleapis.com/download/';
  let playMode='denied',playCalls=[];
  await ctx.route('https://auroraoss.com/**',route=>{
    playCalls.push('auth');
    assert.equal(new URL(route.request().url()).pathname,'/api/auth');
    if(playMode==='denied')return route.fulfill({status:403});
    return route.fulfill({json:{authToken:'synthetic-fixture-token',gsfId:'1'}});
  });
  await ctx.route('https://google-play-downloader.basil-as.workers.dev/**',route=>{
    playCalls.push('worker-auth');
    assert.equal(new URL(route.request().url()).pathname,'/api/auth');
    if(playMode==='denied')return route.fulfill({status:403});
    return route.fulfill({json:{authToken:'synthetic-fixture-token',gsfId:'1'}});
  });
  await ctx.route('https://android.clients.google.com/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    playCalls.push(path);
    assert.equal((await route.request().allHeaders()).authorization,'Bearer synthetic-fixture-token');
    if(path==='/fdfe/details'){
      const doc=[...field(1,id),...field(13,field(1,field(3,123)))];
      return route.fulfill({body:Buffer.from(field(1,field(2,field(4,doc))))});
    }
    if(path==='/fdfe/delivery'){
      const files=[...field(1,base.length),...field(3,playCdn+'base'),...field(29,123)];
      if(playMode==='split')files.push(...field(15,[...field(1,'config.arm64_v8a'),...field(2,split.length),...field(5,playCdn+'split')]));
      return route.fulfill({body:Buffer.from(field(1,field(21,field(2,files))))});
    }
    return route.abort();
  });
  await ctx.route(playCdn+'**',async route=>{
    const part=new URL(route.request().url()).pathname;
    playCalls.push(part);
    assert.equal((await route.request().allHeaders()).authorization,undefined);
    assert.equal((await route.request().allHeaders()).cookie,undefined);
    if(part==='/download/base')return route.fulfill({body:base});
    if(part==='/download/split')return route.fulfill({body:split});
    return route.abort();
  });
  async function checkAndroidIdentity(tab,parts){
    const details=tab.locator('.file-details');
    await details.getByText('Имя пакета и версия проверены',{exact:true}).waitFor();
    assert.equal(await details.locator('dt').filter({hasText:'versionCode'}).locator('xpath=following-sibling::dd[1]').innerText(),'123');
    assert.equal(await details.locator('dt').filter({hasText:'Частей APK'}).locator('xpath=following-sibling::dd[1]').innerText(),String(parts));
  }
  async function save(tab) {
    const saved = tab.waitForEvent('download');
    saved.catch(() => {});
    await tab.locator('button.primary').click();
    try {
      await tab.locator('a[download], [role=status].error').first().waitFor();
      assert.equal(await tab.locator('[role=status].error').count(), 0);
      return await saved;
    } catch (error) {
      console.error('Download stage', await tab.locator('[role=status]').innerText(),
        { huaweiCalls, cdnCalls, rustoreCalls: calls.length });
      throw error;
    }
  }
  for (const [store, url, key] of [
    ['gallery', 'https://appgallery.huawei.com/app/C123', 'C123'],
    ['play', 'https://play.google.com/store/apps/details?id=' + id, id],
    ['rustore', 'https://www.rustore.ru/catalog/app/' + id, id],
  ]) {
    const { pop, page } = await openPopup(ctx, url + (url.includes('?') ? '&' : '?') + 'ref=ignored');
    const install = pop.locator('.store-panel a');
    assert.equal(await install.count(), store === 'play' ? 1 : 0);
    if (store === 'play') {
      assert.equal(await install.getAttribute('href'), url);
      assert.equal(await install.getAttribute('rel'), 'noopener noreferrer');
    }
    const opened = ctx.waitForEvent('page');
    await pop.locator('.store-panel button').click();
    const tab = await opened;
    tab.on('pageerror', error => console.error(store, error.name, error.message));
    await tab.waitForSelector('h1');
    assert.equal(new URL(tab.url()).search, '?store=' + store + '&id=' + key);
    assert.equal(await tab.locator('h1').innerText(), key);
    if (process.env.FAS_LAYOUT_SHOTS && store === 'rustore') {
      await pop.locator('.popup').screenshot({ path: process.env.FAS_LAYOUT_SHOTS + '/store-popup.png' });
      await tab.screenshot({ path: process.env.FAS_LAYOUT_SHOTS + '/store-tab.png' });
    }
    await pop.close();
    await page.close();
    assert.equal(calls.length, 0);
    if (store === 'gallery') {
      assert.equal(huaweiCalls, 0);
      const file = await save(tab);
      assert.equal(file.suggestedFilename(), id + '-123.apk');
      assert.deepEqual(await readFile(await file.path()), base);
      await checkAndroidIdentity(tab,1);
    }
    if (store === 'rustore') {
      const file = await save(tab);
      assert.equal(file.suggestedFilename(), id + '-123.apks');
      const archive = await readFile(await file.path());
      assert.ok(archive.includes(base) && archive.includes(split) && archive.includes('meta.sai_v1.json'));
      assert.equal(calls.length, 4);
      await checkAndroidIdentity(tab,2);
    }
    if (store === 'play') {
      assert.deepEqual(playCalls,[]);
      await tab.locator('button.primary').click();
      const link = tab.locator('.actions a[target="_blank"]');
      assert.equal(await link.getAttribute('href'), 'https://basil-as.github.io/google-play-downloader/?package=' + id);
      assert.deepEqual(playCalls,['auth','worker-auth']);
      playMode='single';playCalls=[];
      const single=await save(tab);
      assert.equal(single.suggestedFilename(),id+'-123-arm64.apk');
      assert.deepEqual(await readFile(await single.path()),base);
      assert.deepEqual(playCalls,['auth','/fdfe/details','/fdfe/delivery','/download/base']);
      await checkAndroidIdentity(tab,1);
      await tab.reload();await tab.locator('h1').waitFor();
      playMode='split';playCalls=[];
      const multiple=await save(tab);
      assert.equal(multiple.suggestedFilename(),id+'-123-arm64.apks');
      const archive=await readFile(await multiple.path());
      assert.ok(archive.includes(base)&&archive.includes(split)&&archive.includes('meta.sai_v1.json'));
      assert.deepEqual(playCalls,['auth','/fdfe/details','/fdfe/delivery','/download/base','/download/split']);
      await checkAndroidIdentity(tab,2);
    }
    await tab.close();
  }
  console.log('Android stores: detection, opt-in, denied Aurora fallback, Google Play APK/APKS, RuStore APKS and AppGallery APK; manifest identity and original bytes; synthetic fixtures');
} finally { await ctx.close(); cleanup(); }
