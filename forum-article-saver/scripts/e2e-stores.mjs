import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launch, cleanup, openPopup } from './harness.mjs';
import { assertPopupSurface } from './popup-layout-assert.mjs';
import { fixtureApk } from '../src/stores/rustore-fixture.mjs';
import { playField as field } from '../src/stores/play-fixture.mjs';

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
  // Actual FDFE decoding and package transport against synthetic Worker API responses.
  const playCdn = 'https://play.googleapis.com/download/';
  let playMode = 'denied', playCalls = [];
  await ctx.route('https://google-play-downloader.basil-as.workers.dev/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth') {
      const tag = url.searchParams.get('mode') === 'anonymous' ? 'worker-auth-anonymous' : 'worker-auth';
      playCalls.push(tag);
      if (playMode === 'denied') return route.fulfill({ status: 403 });
      return route.fulfill({ json: { authToken: 'synthetic-fixture-token', gsfId: '1' } });
    }
    if (url.pathname.startsWith('/api/fdfe/')) {
      playCalls.push(url.pathname);
      const rawHeader = (await route.request().allHeaders())['x-play-headers'];
      assert.ok(rawHeader, 'X-Play-Headers must be sent to Worker /api/fdfe/*');
      const b64 = rawHeader.replace(/-/g, '+').replace(/_/g, '/');
      const forwarded = JSON.parse(Buffer.from(b64 + '='.repeat((4 - (b64.length % 4)) % 4), 'base64').toString('utf8'));
      assert.equal(new Headers(forwarded).get('authorization'), 'Bearer synthetic-fixture-token');
      if (url.pathname === '/api/fdfe/details') {
        const doc = [...field(1, id), ...field(13, field(1, field(3, 123)))];
        return route.fulfill({ body: Buffer.from(field(1, field(2, field(4, doc)))) });
      }
      if (url.pathname === '/api/fdfe/delivery') {
        const files = [...field(1, base.length), ...field(3, playCdn + 'base'), ...field(29, 123)];
        if (playMode === 'split') files.push(...field(15, [...field(1, 'config.arm64_v8a'), ...field(2, split.length), ...field(5, playCdn + 'split')]));
        return route.fulfill({ body: Buffer.from(field(1, field(21, field(2, files)))) });
      }
    }
    if (url.pathname === '/api/download') {
      playCalls.push('/api/download');
      const target = url.searchParams.get('url');
      if (target === playCdn + 'base') return route.fulfill({ body: base });
      if (target === playCdn + 'split') return route.fulfill({ body: split });
    }
    return route.abort();
  });
  await ctx.route(playCdn + '**', async route => {
    const part = new URL(route.request().url()).pathname;
    playCalls.push(part);
    assert.equal((await route.request().allHeaders()).authorization, undefined);
    assert.equal((await route.request().allHeaders()).cookie, undefined);
    if (part === '/download/base') return route.fulfill({ body: base });
    if (part === '/download/split') return route.fulfill({ body: split });
    return route.abort();
  });

  async function checkAndroidIdentity(surface, parts) {
    const details = surface.locator('.file-details');
    await details.getByText('Имя пакета и версия проверены', { exact: true }).waitFor();
    assert.equal(await details.locator('dt').filter({ hasText: 'versionCode' }).locator('xpath=following-sibling::dd[1]').innerText(), '123');
    assert.equal(await details.locator('dt').filter({ hasText: 'Частей APK' }).locator('xpath=following-sibling::dd[1]').innerText(), String(parts));
  }

  async function saveDirect(surface) {
    const pagesBefore = ctx.pages().length;
    const saved = surface.waitForEvent('download');
    saved.catch(() => {});
    await surface.locator('.store-panel button.primary').click();
    try {
      await surface.locator('.store-panel a[download], .store-panel [role=alert]').first().waitFor();
      assert.equal(await surface.locator('.store-panel [role=alert]').count(), 0);
      assert.equal(ctx.pages().length, pagesBefore, 'Direct in-popup download must not open an extra tab');
      return await saved;
    } catch (error) {
      console.error('Direct download stage', await surface.locator('.store-panel [role=status], .store-panel [role=alert]').allInnerTexts(),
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
    await pop.locator('.store-panel').waitFor();
    await assertPopupSurface(pop, '.store-panel');
    assert.equal(await pop.locator('.source-identity-article').count(), 1, 'Store popup uses rich source identity card');
    assert.equal(await pop.locator('[role=alert]').count(), 0, 'Store popup shows no injection error');

    const install = pop.locator('.store-panel a');
    assert.equal(await install.count(), store === 'play' ? 1 : 0);
    if (store === 'play') {
      assert.equal(await install.getAttribute('href'), url);
      assert.equal(await install.getAttribute('rel'), 'noopener noreferrer');
    }

    if (process.env.FAS_LAYOUT_SHOTS && store === 'rustore') {
      await pop.locator('.popup').screenshot({ path: process.env.FAS_LAYOUT_SHOTS + '/store-popup.png', omitBackground: true, scale: 'css' });
    }

    if (store === 'gallery') {
      assert.equal(huaweiCalls, 0);
      const file = await saveDirect(pop);
      assert.equal(file.suggestedFilename(), id + '-123.apk');
      assert.deepEqual(await readFile(await file.path()), base);
      await checkAndroidIdentity(pop, 1);
    }

    if (store === 'rustore') {
      assert.equal(calls.length, 0);
      const file = await saveDirect(pop);
      assert.equal(file.suggestedFilename(), id + '-123.apks');
      const archive = await readFile(await file.path());
      assert.ok(archive.includes(base) && archive.includes(split) && archive.includes('meta.sai_v1.json'));
      assert.equal(calls.length, 4);
      await checkAndroidIdentity(pop, 2);

      // Verify optional pop-out to standalone /store.html tab with autostart=1
      const opened = ctx.waitForEvent('page');
      await pop.locator('.store-panel .store-popout-link').click();
      const tab = await opened;
      await tab.waitForSelector('h1');
      assert.equal(new URL(tab.url()).search, '?store=rustore&id=' + key + '&autostart=1');
      assert.equal(await tab.locator('h1').innerText(), key);
      if (process.env.FAS_LAYOUT_SHOTS) {
        await tab.screenshot({ path: process.env.FAS_LAYOUT_SHOTS + '/store-tab.png' });
      }
      await tab.close();
    }

    if (store === 'play') {
      assert.deepEqual(playCalls, []);
      await pop.locator('.store-panel button.primary').click();
      const link = pop.locator('.store-panel .store-fallback-link');
      await link.waitFor();
      assert.equal(await link.getAttribute('href'), 'https://basil-as.github.io/google-play-downloader/?package=' + id);
      assert.deepEqual(playCalls, ['worker-auth', 'worker-auth-anonymous']);

      playMode = 'single';
      playCalls = [];
      const single = await saveDirect(pop);
      assert.equal(single.suggestedFilename(), id + '-123-arm64.apk');
      assert.deepEqual(await readFile(await single.path()), base);
      assert.deepEqual(playCalls, ['worker-auth', '/api/fdfe/details', '/api/fdfe/delivery', '/api/download']);
      await checkAndroidIdentity(pop, 1);

      await pop.reload();
      await pop.locator('.store-panel').waitFor();
      playMode = 'split';
      playCalls = [];
      const multiple = await saveDirect(pop);
      assert.equal(multiple.suggestedFilename(), id + '-123-arm64.apks');
      const archive = await readFile(await multiple.path());
      assert.ok(archive.includes(base) && archive.includes(split) && archive.includes('meta.sai_v1.json'));
      assert.deepEqual(playCalls, ['worker-auth', '/api/fdfe/details', '/api/fdfe/delivery', '/api/download', '/api/download']);
      await checkAndroidIdentity(pop, 2);

      const diag = await pop.evaluate(() => chrome.runtime.sendMessage({ type: 'fas/debug-read' }));
      const playEvents = (diag?.events ?? []).filter(e => e.site === 'Google Play');
      assert.ok(playEvents.some(e => e.code === 'BLOCKED' && e.httpStatus === 403 && e.item === id), 'Google Play HTTP 403 failure must be logged');
      assert.ok(playEvents.some(e => e.stage === 'delivery' && e.code === 'OK' && e.item === id && e.total === 2), 'Google Play APKS delivery must be logged');
    }

    await pop.close();
    await page.close();
  }
  console.log('Android stores: direct in-popup 1-click downloads, pop-out tab, Worker-first Google Play APK/APKS + diagnostics log, RuStore APKS and AppGallery APK; manifest identity and original bytes; synthetic fixtures');
} finally { await ctx.close(); cleanup(); }
