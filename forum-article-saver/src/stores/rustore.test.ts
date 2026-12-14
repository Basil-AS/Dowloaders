// @vitest-environment node
import { detectRustore } from '../sites/stores';
import { describe, expect, it, vi } from 'vitest';
import { downloadRustore } from './rustore';
import { fixtureApk } from './rustore-fixture.mjs';

const id = 'com.example.app';
const app = { packageName: id, appId: 10, versionCode: 123 };
const cdn = 'https://static.rustore.ru/';
const ok = (body: object) => Response.json({ code: 'OK', body });
function mock(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const next = responses.shift();
    if (!next) throw new Error('Unexpected request');
    return next;
  });
  return { signal: new AbortController().signal, fetch, progress: vi.fn() };
}

describe('RuStore', () => {
  it('only accepts exact canonical product pages', () => {
    expect(detectRustore(new URL('https://www.rustore.ru/catalog/app/com.example.app/?ref=share'))).toBe(id);
    for (const url of ['http://rustore.ru/catalog/app/com.test', 'https://user@rustore.ru/catalog/app/com.test',
      'https://rustore.ru.example/catalog/app/com.test', 'https://rustore.ru/catalog/app/com.test/reviews',
      'https://rustore.ru/catalog/app/com%2Ftest', 'https://rustore.ru/catalog/app/com..test'])
      expect(detectRustore(new URL(url))).toBeNull();
  });

  it('uses the upstream profile and builds a verified bundle directly from CDN responses', async () => {
    const base = await fixtureApk(), split = await fixtureApk('config.arm64_v8a');
    const downloadUrls = [{ url: cdn + 'a', size: base.size }, { url: cdn + 'b', size: split.size }];
    const ctx = mock(ok(app), ok({ downloadUrls }), new Response(base), new Response(split));
    const file = await downloadRustore(id, ctx);
    expect(file.filename).toBe(id + '-123.apks');
    const text = await file.blob.text();
    for (const name of ['base.apk', 'config.arm64_v8a.apk', 'meta.sai_v1.json']) expect(text).toContain(name);
    expect(ctx.fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://backapi.rustore.ru/applicationData/overallInfo/' + id,
      'https://backapi.rustore.ru/applicationData/v2/download-link', cdn + 'a', cdn + 'b',
    ]);
    for (const [, init] of ctx.fetch.mock.calls) expect(init).toMatchObject({ credentials: 'omit', redirect: 'error' });
    expect(JSON.parse(String(ctx.fetch.mock.calls[1]?.[1]?.body))).toMatchObject({ appId: 10, withoutSplits: false });
  });

  it('falls back to v1 only when needed and preserves original APK bytes', async () => {
    const blob = await fixtureApk();
    const ctx = mock(ok(app), new Response(null, { status: 404 }), ok({ apkUrl: cdn + 'a' }),
      new Response(blob, { headers: { 'Content-Length': String(blob.size) } }));
    const file = await downloadRustore(id, ctx);
    expect(ctx.fetch.mock.calls[2]?.[0]).toBe('https://backapi.rustore.ru/applicationData/download-link');
    expect(file.filename).toBe(id + '-123.apk');
    expect(await file.blob.arrayBuffer()).toEqual(await blob.arrayBuffer());
  });

  it.each([401, 403, 429, 503])('stops on HTTP %d', async status => {
    const ctx = mock(ok(app), new Response(null, { status }));
    await expect(downloadRustore(id, ctx)).rejects.toThrow('HTTP ' + status);
    expect(ctx.fetch).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid batches before fetching any parts', async () => {
    const first = { url: cdn + 'a', size: 12 };
    for (const second of [first, { url: 'https://static.rustore.ru.example/b', size: 10 },
      { url: cdn + 'b', size: 512 * 1024 * 1024 }]) {
      const ctx = mock(ok(app), ok({ downloadUrls: [first, second] }));
      await expect(downloadRustore(id, ctx)).rejects.toThrow(/CDN|512/);
      expect(ctx.fetch).toHaveBeenCalledTimes(2);
    }
  });

  it('refuses mismatched package names, versions and lone splits', async () => {
    for (const blob of [await fixtureApk('', 'com.other.app'), await fixtureApk('', id, 42), await fixtureApk('config.en')]) {
      const ctx = mock(ok(app), ok({ downloadUrls: [{ url: cdn + 'a', size: blob.size }] }), new Response(blob));
      await expect(downloadRustore(id, ctx)).rejects.toThrow(/не соответствует/);
    }
  });
});

it('stops before contact on invalid package or cancellation', async () => {
  const ctx = mock();
  await expect(downloadRustore('../example', ctx)).rejects.toThrow(/пакета/);
  await expect(downloadRustore(id, { ...ctx, signal: AbortSignal.abort() })).rejects.toThrow();
  expect(ctx.fetch).not.toHaveBeenCalled();
});

it('bounds metadata responses and never reflects invalid JSON or signed URLs', async () => {
  const huge = mock(new Response(' '.repeat(2 * 1024 * 1024 + 1)));
  await expect(downloadRustore(id, huge)).rejects.toThrow(/Слишком большой/);
  const invalid = mock(new Response('https://cdn.rustore.ru/token'));
  await expect(downloadRustore(id, invalid)).rejects.toThrow(/^RuStore вернул некорректный JSON$/);
});
