// @vitest-environment node
import { detectPlay } from '../sites/stores';
import { describe, expect, it, vi } from 'vitest';
import { downloadPlay } from './play';
import { fixtureApk } from './rustore-fixture.mjs';
import {playField as field} from './play-fixture.mjs';

const id = 'com.example.app';
const play = 'https://play.google.com/store/apps/details?id=' + id;
const worker = 'https://google-play-downloader.basil-as.workers.dev';
const cdn = 'https://play.googleapis.com/download/';

function decodeBase64UrlJson(value: string | null): Record<string, string> {
  expect(value).toBeTruthy();
  const base64 = value!.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
}

async function setup(
  mode:
    | 'single'
    | 'split'
    | 'cookies'
    | 'worker-dl-fallback'
    | 'purchase-flow'
    | 'session-fallback'
    | 'wrong'
    | 'forbidden'
    | 'unknown',
) {
  const base = await fixtureApk('', mode === 'wrong' ? 'com.example.other' : id);
  const split = await fixtureApk('config.arm64_v8a');
  const doc = [...field(1, id), ...field(13, field(1, field(3, 123)))];
  const files = [...field(1, base.size), ...field(3, cdn + 'base'), ...field(29, 123)];
  if (mode === 'cookies') {
    files.push(...field(5, [...field(1, 'delivery'), ...field(2, 'cookie-value')]));
  }
  if (mode === 'split' || mode === 'unknown') {
    files.push(...field(15, [...field(1, 'config.arm64_v8a'), ...field(2, split.size),
      ...field(5, mode === 'split' ? cdn + 'split' : 'https://example.org/split')]));
  }
  const deliveryPayload = new Uint8Array(field(1, field(21, field(2, files))));
  const purchasePayload = new Uint8Array(field(1, field(4, field(55, 'tok123'))));

  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error' });
    if (url.href === worker + '/api/auth') {
      return Response.json({ authToken: 'primary-token', gsfId: '1' });
    }
    if (url.href === worker + '/api/auth?mode=anonymous') {
      return Response.json({ authToken: 'anon-token', gsfId: '2' });
    }
    if (url.origin === worker && url.pathname.startsWith('/api/fdfe/')) {
      const forwarded = decodeBase64UrlJson(new Headers(init?.headers).get('x-play-headers'));
      const auth = new Headers(forwarded).get('authorization');
      expect(['Bearer primary-token', 'Bearer anon-token']).toContain(auth);
      if (url.pathname === '/api/fdfe/details') {
        return new Response(new Uint8Array(field(1, field(2, field(4, doc)))));
      }
      if (mode === 'forbidden') {
        return new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (mode === 'session-fallback' && auth === 'Bearer primary-token') {
        if (url.pathname === '/api/fdfe/delivery') return new Response(new Uint8Array(), { status: 403 });
        if (url.pathname === '/api/fdfe/acquire') return new Response(new Uint8Array(), { status: 403 });
        if (url.pathname === '/api/fdfe/purchase') {
          return new Response(new Uint8Array(field(1, 'DF-DFERH-01')), { status: 403 });
        }
      }
      if (mode === 'purchase-flow') {
        if (url.pathname === '/api/fdfe/delivery' && !url.searchParams.get('dtok')) {
          return new Response(new Uint8Array(), { status: 403 });
        }
        if (url.pathname === '/api/fdfe/acquire') {
          return new Response(new Uint8Array(), { status: 403 });
        }
        if (url.pathname === '/api/fdfe/purchase') {
          return new Response(purchasePayload);
        }
        if (url.pathname === '/api/fdfe/delivery' && url.searchParams.get('dtok') === 'tok123') {
          return new Response(deliveryPayload);
        }
      }
      if (url.pathname === '/api/fdfe/delivery') return new Response(deliveryPayload);
    }
    if (url.origin === worker && url.pathname === '/api/download') {
      expect(init?.headers).toBeUndefined();
      const target = url.searchParams.get('url');
      const headers = decodeBase64UrlJson(url.searchParams.get('h'));
      if (mode === 'cookies') expect(headers.Cookie).toBe('delivery=cookie-value');
      if (mode === 'worker-dl-fallback') return new Response(null, { status: 502 });
      if (target === cdn + 'base') return new Response(base);
      if (target === cdn + 'split') return new Response(split);
    }
    expect(init?.headers).toBeUndefined();
    if (url.href === cdn + 'base') return new Response(base);
    if (url.href === cdn + 'split') return new Response(split);
    throw Error('Unexpected request: ' + url.href);
  });
  return { fetch, signal: new AbortController().signal, progress: vi.fn() };
}

describe('Google Play', () => {
  it('only accepts an unambiguous HTTPS app page', () => {
    expect(detectPlay(new URL(play + '&hl=ru'))).toBe(id);
    for (const bad of [play + '&id=com.other', play + '%2F', play.replace('https:', 'http:'),
      play.replace('com/', 'com.example.org/'), play.replace('apps', 'books')]) {
      expect(detectPlay(new URL(bad))).toBeNull();
    }
  });

  it.each(['single', 'split'] as const)('builds a verified %s delivery via Worker API (Worker-first download)', async mode => {
    const ctx = await setup(mode);
    const file = await downloadPlay(id, ctx);
    expect(file.filename).toBe(id + '-123-arm64.' + (mode === 'single' ? 'apk' : 'apks'));
    expect(file.blob.size).toBeGreaterThan(0);
    expect(file.apk).toEqual({packageName:id,versionCode:123,parts:mode==='single'?1:2});
    expect(ctx.fetch).toHaveBeenCalledTimes(mode === 'single' ? 4 : 5);
    expect(String(ctx.fetch.mock.calls[3]?.[0])).toContain(worker + '/api/download?url=');
  });

  it('downloads cookie-authenticated deliveries through Worker /api/download', async () => {
    const ctx = await setup('cookies');
    const file = await downloadPlay(id, ctx);
    expect(file.filename).toBe(id + '-123-arm64.apk');
    expect(file.apk).toEqual({ packageName: id, versionCode: 123, parts: 1 });
    expect(ctx.fetch).toHaveBeenCalledTimes(4);
    expect(String(ctx.fetch.mock.calls[3]?.[0])).toContain(worker + '/api/download?url=');
  });

  it('falls back to direct Google CDN when Worker /api/download returns HTTP 502 on a cookie-free APK', async () => {
    const ctx = await setup('worker-dl-fallback');
    const file = await downloadPlay(id, ctx);
    expect(file.filename).toBe(id + '-123-arm64.apk');
    expect(ctx.fetch).toHaveBeenCalledTimes(5);
    expect(String(ctx.fetch.mock.calls[3]?.[0])).toContain(worker + '/api/download?url=');
    expect(String(ctx.fetch.mock.calls[4]?.[0])).toBe(cdn + 'base');
  });

  it('completes acquire -> purchase -> delivery(dtok) when initial pre-acquire delivery returns HTTP 403', async () => {
    const ctx = await setup('purchase-flow');
    const file = await downloadPlay(id, ctx);
    expect(file.filename).toBe(id + '-123-arm64.apk');
    expect(file.apk).toEqual({ packageName: id, versionCode: 123, parts: 1 });
    const paths = ctx.fetch.mock.calls.map(c => new URL(String(c[0])).pathname);
    expect(paths).toEqual([
      '/api/auth',
      '/api/fdfe/details',
      '/api/fdfe/delivery',
      '/api/fdfe/acquire',
      '/api/fdfe/purchase',
      '/api/fdfe/delivery',
      '/api/download',
    ]);
  });

  it('falls back to /api/auth?mode=anonymous when primary session purchase fails with 403', async () => {
    const ctx = await setup('session-fallback');
    const file = await downloadPlay(id, ctx);
    expect(file.filename).toBe(id + '-123-arm64.apk');
    const urls = ctx.fetch.mock.calls.map(c => String(c[0]));
    expect(urls.some(u => u === worker + '/api/auth')).toBe(true);
    expect(urls.some(u => u === worker + '/api/auth?mode=anonymous')).toBe(true);
  });

  it.each(['forbidden', 'unknown', 'wrong'] as const)('fails closed on %s', async mode => {
    const ctx = await setup(mode);
    await expect(downloadPlay(id, ctx)).rejects.toThrow();
    expect(ctx.fetch).toHaveBeenCalledTimes(mode === 'wrong' ? 4 : 6);
  });
});

it('stops before FDFE if the Worker auth response exceeds its budget', async () => {
  const ctx = await setup('single');
  ctx.fetch.mockResolvedValueOnce(Response.json({ authToken:'test', gsfId:'1', extra:'x'.repeat(262144) }));
  await expect(downloadPlay(id, ctx)).rejects.toThrow(/google-play-downloader/);
  expect(ctx.fetch).toHaveBeenCalledTimes(1);
});

it('falls back to Worker anonymous auth when default /api/auth returns HTTP 503', async () => {
  const ctx = await setup('single');
  ctx.fetch.mockResolvedValueOnce(new Response('Unavailable', { status: 503 }));
  ctx.fetch.mockResolvedValueOnce(Response.json({ authToken: 'anon-token', gsfId: '2' }));
  const file = await downloadPlay(id, ctx);
  expect(file.filename).toBe(id + '-123-arm64.apk');
  expect(ctx.fetch).toHaveBeenCalledTimes(5);
  expect(String(ctx.fetch.mock.calls[0]?.[0])).toBe(worker + '/api/auth');
  expect(String(ctx.fetch.mock.calls[1]?.[0])).toBe(worker + '/api/auth?mode=anonymous');
});
