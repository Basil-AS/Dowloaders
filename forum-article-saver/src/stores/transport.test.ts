// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { storeFetch } from './transport';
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
