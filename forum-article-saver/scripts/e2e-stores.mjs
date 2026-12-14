import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launch, cleanup, openPopup } from './harness.mjs';
import { fixtureApk } from '../src/stores/rustore-fixture.mjs';

const ctx = await launch();
ctx.setDefaultTimeout(15000);
const id = 'com.example.app';
const base = Buffer.from(await (await fixtureApk()).arrayBuffer());
const split = Buffer.from(await (await fixtureApk('config.arm64_v8a')).arrayBuffer());

// Fulfil fetch inside the extension tab. Its privileged cross-origin requests
// are not reliably intercepted by page routing. No external network required.
async function installFixtures(tab) {
  await tab.evaluate(({ id, baseBytes, splitBytes }) => {
    const bytes = [Uint8Array.from(baseBytes), Uint8Array.from(splitBytes)];
    const urls = bytes.map((data, i) => ({ url: 'https://static.rustore.ru/' + i, size: data.length }));
    const apk = 'https://cdn.dbankcdn.com/files/app.apk';
    const detail = { appid: 'C123', packageName: id, versionName: '1.0', versionCode: 123, url: apk, size: bytes[0].length };
    window.fixtureRequests = [];
    globalThis.fetch = async (input, init) => {
      const url = new URL(input);
      window.fixtureRequests.push(url.hostname);
      if (init.credentials !== 'omit' || init.redirect !== 'error') throw Error('Unexpected transport');
      if (url.href === 'https://auroraoss.com/api/auth') return new Response(null, {status:403});
      if (url.href === apk) return new Response(bytes[0]);
      if (url.hostname === 'store-dre.hispace.dbankcloud.com') {
        const method = new URLSearchParams(init.body).get('method');
        if (method === 'client.front2') return Response.json({ sign: 'test', serviceZone: 'DE' });
        if (method === 'client.appDetailById') return Response.json({ rtnCode: 0, detailInfo: [detail] });
      }
      if (url.hostname === 'backapi.rustore.ru') {
        const body = url.pathname.endsWith('/' + id)
          ? { appId: 10, packageName: id, versionCode: 123 }
          : { downloadUrls: urls, versionCode: 123 };
        return Response.json({ code: 'OK', body });
      }
      const index = urls.findIndex(row => row.url === url.href);
      if (index >= 0) return new Response(bytes[index]);
      throw Error('Unexpected request');
    };
  }, { id, baseBytes: [...base], splitBytes: [...split] });
}

async function save(tab) {
  // In the offline fixture only, retain JS exception classes and call sites
  // so an adapter error hidden behind the translated UI can be diagnosed.
  const debug = await ctx.newCDPSession(tab);
  const errors = [];
  debug.on('Debugger.paused', event => {
    if (event.data) errors.push([event.data.description?.split('\n')[0]?.slice(0, 130),
      event.callFrames.slice(0, 3).map(f => [f.functionName, f.location.columnNumber])]);
    void debug.send('Debugger.resume').catch(() => {});
  });
  await debug.send('Debugger.enable');
  await debug.send('Debugger.setPauseOnExceptions', {state:'all'});
  const saved = tab.waitForEvent('download');
  saved.catch(() => {});
  await tab.locator('button.primary').click();
  try {
    await tab.locator('a[download], [role=status].error').first().waitFor();
    assert.equal(await tab.locator('[role=status].error').count(), 0);
    return await saved;
  } catch (error) {
    console.error('Fixture exceptions', JSON.stringify(errors.slice(-5)));
    console.error('Download stage', await tab.locator('[role=status]').innerText(), await tab.evaluate(async () => ({
      requests: window.fixtureRequests,
      access: await chrome.permissions.contains({ origins: ['<all_urls>'] }),
    })));
    throw error;
  } finally { await debug.detach(); }
}

try {
  for (const [store, url, key, requests] of [
    ['gallery', 'https://appgallery.huawei.com/app/C123', 'C123', 3],
    ['play', 'https://play.google.com/store/apps/details?id=' + id, id, 1],
    ['rustore', 'https://www.rustore.ru/catalog/app/' + id, id, 4],
  ]) {
    const { pop, page } = await openPopup(ctx, url + (url.includes('?') ? '&' : '?') + 'ref=ignored');
    const opened = ctx.waitForEvent('page');
    await pop.locator('.store-panel button').click();
    const tab = await opened;
    tab.on('pageerror', error => console.error(store, error.name, error.message));
    await tab.waitForSelector('h1');
    assert.equal(new URL(tab.url()).search, '?store=' + store + '&id=' + key);
    assert.equal(await tab.locator('h1').innerText(), key);
    await installFixtures(tab);
    if (process.env.FAS_LAYOUT_SHOTS && store === 'rustore') {
      await pop.locator('.popup').screenshot({ path: process.env.FAS_LAYOUT_SHOTS + '/store-popup.png' });
      await tab.screenshot({ path: process.env.FAS_LAYOUT_SHOTS + '/store-tab.png' });
    }
    await pop.close();
    await page.close();
    assert.equal(await tab.evaluate(() => window.fixtureRequests.length), 0);
    if (store === 'gallery') {
      const file = await save(tab);
      assert.equal(file.suggestedFilename(), id + '-123.apk');
      assert.deepEqual(await readFile(await file.path()), base);
    }
    if (store === 'rustore') {
      const file = await save(tab);
      assert.equal(file.suggestedFilename(), id + '-123.apks');
      const archive = await readFile(await file.path());
      assert.ok(archive.includes(base) && archive.includes(split) && archive.includes('meta.sai_v1.json'));
    }
    if (store === 'play') {
      await tab.locator('button.primary').click();
      const link = tab.locator('a[target="_blank"]');
      assert.equal(await link.getAttribute('href'), 'https://basil-as.github.io/google-play-downloader/?package=' + id);
    }
    assert.equal(await tab.evaluate(() => window.fixtureRequests.length), requests);
    await tab.close();
  }
  console.log('Store detection, opt-in, fallback, APK and APKS downloads passed');
} finally { await ctx.close(); cleanup(); }
