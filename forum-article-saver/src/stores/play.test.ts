// @vitest-environment node
import { detectPlay } from '../sites/stores';
import { describe, expect, it, vi } from 'vitest';
import { downloadPlay } from './play';
import { fixtureApk } from './rustore-fixture.mjs';
import {playField as field} from './play-fixture.mjs';

const id = 'com.example.app';
const play = 'https://play.google.com/store/apps/details?id=' + id;
const cdn = 'https://play.googleapis.com/download/';
async function setup(mode: 'single' | 'split' | 'cookies' | 'wrong' | 'forbidden' | 'unknown') {
  const base = await fixtureApk('', mode === 'wrong' ? 'com.example.other' : id);
  const split = await fixtureApk('config.arm64_v8a');
  const doc = [...field(1, id), ...field(13, field(1, field(3, 123)))];
  const files = [...field(1, base.size), ...field(3, cdn + 'base'), ...field(29, 123)];
  if (mode === 'cookies') files.push(...field(5, field(1, 'delivery')));
  if (mode === 'split' || mode === 'unknown') {
    files.push(...field(15, [...field(1, 'config.arm64_v8a'), ...field(2, split.size),
      ...field(5, mode === 'split' ? cdn + 'split' : 'https://example.org/split')]));
  }
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error' });
    if (url.href === 'https://auroraoss.com/api/auth') return Response.json({ authToken: 'test', gsfId: '1' });
    if (url.origin === 'https://android.clients.google.com') {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test');
      if (url.pathname === '/fdfe/details') return new Response(new Uint8Array(field(1, field(2, field(4, doc)))));
      if (mode === 'forbidden') return new Response(null, { status: 403 });
      if (url.pathname === '/fdfe/delivery') return new Response(new Uint8Array(field(1, field(21, field(2, files)))));
    }
    expect(init?.headers).toBeUndefined();
    if (url.href === cdn + 'base') return new Response(base);
    if (url.href === cdn + 'split') return new Response(split);
    throw Error('Unexpected request');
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

  it.each(['single', 'split'] as const)('builds a verified %s delivery locally', async mode => {
    const ctx = await setup(mode);
    const file = await downloadPlay(id, ctx);
    expect(file.filename).toBe(id + '-123-arm64.' + (mode === 'single' ? 'apk' : 'apks'));
    expect(file.blob.size).toBeGreaterThan(0);
    expect(file.apk).toEqual({packageName:id,versionCode:123,parts:mode==='single'?1:2});
    expect(ctx.fetch).toHaveBeenCalledTimes(mode === 'single' ? 4 : 5);
  });

  it.each(['cookies', 'forbidden', 'unknown', 'wrong'] as const)('fails closed on %s', async mode => {
    const ctx = await setup(mode);
    await expect(downloadPlay(id, ctx)).rejects.toThrow();
    expect(ctx.fetch).toHaveBeenCalledTimes(mode === 'wrong' ? 4 : 3);
  });
});

it('stops before Google if the anonymous login response exceeds its budget', async () => {
  const ctx = await setup('single');
  ctx.fetch.mockResolvedValueOnce(Response.json({ authToken:'test', gsfId:'1', extra:'x'.repeat(262144) }));
  await expect(downloadPlay(id, ctx)).rejects.toThrow(/анонимного профиля/);
  expect(ctx.fetch).toHaveBeenCalledTimes(1);
});

it('falls back to the Google Play downloader worker auth when Aurora returns HTTP 403', async () => {
  const ctx = await setup('single');
  ctx.fetch.mockResolvedValueOnce(new Response('Forbidden', { status: 403 }));
  ctx.fetch.mockResolvedValueOnce(Response.json({ authToken: 'test', gsfId: '1' }));
  const file = await downloadPlay(id, ctx);
  expect(file.filename).toBe(id + '-123-arm64.apk');
  expect(ctx.fetch).toHaveBeenCalledTimes(5);
  expect(String(ctx.fetch.mock.calls[0]?.[0])).toBe('https://auroraoss.com/api/auth');
  expect(String(ctx.fetch.mock.calls[1]?.[0])).toBe('https://google-play-downloader.basil-as.workers.dev/api/auth');
});
