import { detectGallery } from '../sites/stores';
import { describe, expect, it, vi } from 'vitest';
import { downloadGallery } from './gallery';
import { fixtureApk } from './rustore-fixture.mjs';

const apk = 'https://cdn.dbankcdn.com/files/app.apk?signature=temporary';
const detail = {
  appid: 'C123', packageName: 'org.example.app', versionName: '1.0', versionCode: 12, url: apk,
};

function context(item = detail, status = 200, binary?: Blob) {
  const request = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (url === apk) return new Response(await binary!.arrayBuffer());
    const method = new URLSearchParams(String(init?.body)).get('method');
    if (method === 'client.front2') return Response.json({ sign: 'test', serviceZone: 'RU' }, { status });
    if (method === 'client.getTabDetail')
      return Response.json({ rtnCode: 0, layoutData: [{ dataList: [detail] }] });
    if (method === 'client.appDetailById') return Response.json({ rtnCode: 0, detailInfo: [{...item, size: binary?.size}] });
    throw new Error('Unexpected request');
  });
  return { signal: new AbortController().signal, progress: vi.fn(), fetch: request };
}

describe('AppGallery', () => {
  it('accepts official product URLs and ignores tracking parameters', () => {
    expect(detectGallery(new URL('https://appgallery.huawei.com/app/C123?x=' + 'a'.repeat(500)))).toBe('C123');
    expect(detectGallery(new URL('https://appgallery.huawei.ru/#/app/c123?x=1'))).toBe('C123');
    expect(detectGallery(new URL('https://appgallery.cloud.huawei.com/appDetail?pkgName=org.example.app'))).toBe(detail.packageName);
    for (const link of ['http://appgallery.huawei.com/app/C123', 'https://appgallery.huawei.com.example/app/C123',
      'https://appgallery.huawei.com/search?q=C123', 'https://appgallery.huawei.com/app/detail?id=a.b&id=c.d'])
      expect(detectGallery(new URL(link))).toBeNull();
  });

  it('uses the upstream regional handshake and checks the APK before saving', async () => {
    const binary = await fixtureApk('', detail.packageName, 12);
    const ctx = context(detail, 200, binary);
    const file = await downloadGallery(detail.packageName, ctx);
    expect(file.filename).toBe('org.example.app-12.apk');
    expect(file.blob.size).toBe(binary.size);
    expect(ctx.fetch.mock.calls[1]?.[0]).toContain('.dbankcloud.ru/');
    expect(ctx.fetch).toHaveBeenLastCalledWith(apk, expect.objectContaining({ redirect: 'error' }));
    for (const [, init] of ctx.fetch.mock.calls) expect(init?.credentials).toBe('omit');
  });

  it('stops at a rate limit and rejects an untrusted URL or mismatched package before CDN access', async () => {
    const limited = context(detail, 429);
    await expect(downloadGallery('C123', limited)).rejects.toMatchObject({ status: 429 });
    expect(limited.fetch).toHaveBeenCalledTimes(1);
    for (const item of [{ ...detail, url: 'https://cdn.dbankcdn.com.example/app.apk' },
      { ...detail, packageName: 'org.example.other' }]) {
      const ctx = context(item);
      await expect(downloadGallery(detail.packageName, ctx)).rejects.toThrow();
      expect(ctx.fetch).toHaveBeenCalledTimes(3);
    }
  });

  it('does not contact Huawei after cancellation', async () => {
    const ctx = { ...context(), signal: AbortSignal.abort() };
    await expect(downloadGallery('C123', ctx)).rejects.toMatchObject({ name: 'AbortError' });
    expect(ctx.fetch).not.toHaveBeenCalled();
  });

  it('rejects split APKs and wrong versions', async () => {
    for (const [split, versionCode] of [['arm64', 12], ['', 13]] as const) {
      const binary = await fixtureApk(split, detail.packageName, versionCode);
      await expect(downloadGallery('C123', context(detail, 200, binary))).rejects.toThrow(/не соответствует/);
    }
  });
});
