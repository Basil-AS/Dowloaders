// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { boundedResponse, storeFetch, trackTransfer } from './transport';
import { detectStore, fallbackLink, parseTarget } from '../sites/stores';

it('keeps network requests on the selected store and drops browser credentials', async () => {
  const request = vi.fn<typeof fetch>(async () => new Response('ok'));
  const ctrl = new AbortController();
  const send = storeFetch(['https://*.example.org/*'], ctrl.signal, request);
  for (const bad of ['https://example.org.invalid/', 'http://example.org/', 'https://otherexample.org/',
    'https://user@example.org/', 'https://example.org:8080/']) await expect(send(bad)).rejects.toThrow();
  const url = 'https://cdn.example.org/file';
  await send(url, { credentials: 'include', redirect: 'follow' });
  expect(request).toHaveBeenCalledWith(url, expect.objectContaining({ credentials:'omit', redirect:'error', referrerPolicy:'no-referrer' }));
  ctrl.abort();
  await expect(send(url)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});

it('round trips the package alone and rejects invalid download requests', () => {
  for (const url of ['https://appgallery.huawei.com/app/C123', 'https://rustore.ru/catalog/app/com.example',
    'https://play.google.com/store/apps/details?id=com.example']) {
    const target = detectStore(url + '#example')!;
    const {store, id} = target;
    expect(parseTarget(new URLSearchParams({store,id}).toString())).toEqual(target);
    expect([...new URL(fallbackLink(target)).searchParams.values()]).toEqual([id]);
  }
  for (const query of ['store=play&id=C123', 'store=unknown&id=com.example', 'store=play&id=a.b&id=c.d',
    'store=gallery&id=https://example.org', 'store=play&store=gallery&id=a.b']) expect(parseTarget(query)).toBeNull();
});

it('bounds decoded API chunks even when the advertised size is smaller', async () => {
  const make = () => new Response(new ReadableStream({
    start(c) {
      c.enqueue(Uint8Array.of(1, 2));
      c.enqueue(Uint8Array.of(3, 4));
      c.close();
    },
  }), { status: 400, headers: { 'Content-Length': '1' } });
  const result = boundedResponse(make(), 4);
  expect(result.status).toBe(400);
  expect(await result.bytes()).toEqual(Uint8Array.of(1, 2, 3, 4));
  await expect(boundedResponse(make(), 3).arrayBuffer()).rejects.toThrow('Слишком большой');
});

it('reports cumulative progress across split files without changing bytes', async () => {
  const update = vi.fn();
  const monitor = trackTransfer(update);
  expect(await monitor(new Response('ab'), 2, 5).text()).toBe('ab');
  expect(await monitor(new Response('cde'), 3, 5).text()).toBe('cde');
  expect(update.mock.calls).toEqual([[2, 5], [5, 5]]);
  await expect(monitor(new Response('excess'), 1, 6).text()).rejects.toThrow();
  expect(update).toHaveBeenCalledTimes(2);
});

it('distinguishes wildcard permission patterns from exact hosts', async () => {
  const request = vi.fn<typeof fetch>(async () => new Response('ok'));
  const signal = new AbortController().signal;
  const send = storeFetch(['https://*.example.org/*', 'https://api.example.net/*'], signal, request);
  await send('https://example.org/');
  await send('https://store.eu.example.org/');
  await send('https://api.example.net/');
  await expect(send('https://sub.api.example.net/')).rejects.toThrow();
  expect(() => storeFetch(['https://*/*'], signal, request)).toThrow();
  expect(request).toHaveBeenCalledTimes(3);
});
