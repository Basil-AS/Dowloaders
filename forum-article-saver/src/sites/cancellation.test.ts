import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from '../core/cache';
import type { Ctx, ExtractOptions } from '../core/types';
import { discourse } from './discourse';
import { xenforo } from './xenforo';
import { reddit } from './reddit';
import { habr } from './habr';
import { github } from './github';

const OPTS: ExtractOptions = {
  format: 'md',
  lang: 'ru',
  percent: 100,
  comments: true,
  images: 'none',
  links: true,
  code: true,
  quotes: true,
  minScore: 0,
  maxDepth: 5,
  concurrency: 2,
  delayMs: 0,
  github: { state: 'all', maxItems: 50, maxFileKb: 100, include: '', exclude: '' },
};

const noop = () => {};

function abortedCtx(url: string, html: string, fetchImpl: typeof fetch, signal: AbortSignal): Ctx {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return { url: new URL(url), doc, fetch: fetchImpl, bgFetch: fetchImpl, cache: new TtlCache(), signal };
}

describe('adapter AbortSignal cancellation', () => {
  it('aborts Discourse multi-chunk fetch without swallowing AbortError', async () => {
    const ctl = new AbortController();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.endsWith('/t/10.json')) {
        return new Response(JSON.stringify({
          title: 'Topic',
          post_stream: {
            stream: [1, 2, 3, 4],
            posts: [{ id: 1, post_number: 1, username: 'a', cooked: '<p>first</p>', created_at: '2025-01-01T00:00:00Z' }],
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      ctl.abort(new DOMException('Cancelled', 'AbortError'));
      throw ctl.signal.reason;
    }) as unknown as typeof fetch;

    const ctx = abortedCtx('https://meta.discourse.org/t/demo/10', '<meta name="generator" content="Discourse">', fetcher, ctl.signal);
    await expect(discourse.extract(ctx, OPTS, noop)).rejects.toThrow(/Cancelled|Abort/i);
  });

  it('aborts XenForo multi-page fetch without recording page errors', async () => {
    const ctl = new AbortController();
    const fetcher = vi.fn(async () => {
      ctl.abort(new DOMException('Cancelled', 'AbortError'));
      throw ctl.signal.reason;
    }) as unknown as typeof fetch;

    const html = `<html id="XF"><body><h1 class="p-title-value">Thread</h1>
      <div class="pageNav" data-last="3"></div>
      <article class="message--post" data-content="post-1" data-author="u1"><div class="message-body"><div class="bbWrapper">Hello</div></div></article>
    </body></html>`;
    const ctx = abortedCtx('https://xdaforums.com/t/demo.123/', html, fetcher, ctl.signal);
    await expect(xenforo.extract(ctx, OPTS, noop)).rejects.toThrow(/Cancelled|Abort/i);
  });

  it('aborts Reddit JSON fetch without falling back to DOM scraping', async () => {
    const ctl = new AbortController();
    const fetcher = vi.fn(async () => {
      ctl.abort(new DOMException('Cancelled', 'AbortError'));
      throw ctl.signal.reason;
    }) as unknown as typeof fetch;

    const html = '<shreddit-post post-title="Fallback" author="u1"><div slot="text-body">Body</div></shreddit-post>';
    const ctx = abortedCtx('https://www.reddit.com/r/test/comments/abc123/demo/', html, fetcher, ctl.signal);
    await expect(reddit.extract(ctx, OPTS, noop)).rejects.toThrow(/Cancelled|Abort/i);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('aborts Habr comments fetch without downgrading to a warning', async () => {
    const ctl = new AbortController();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/comments/')) {
        ctl.abort(new DOMException('Cancelled', 'AbortError'));
        throw ctl.signal.reason;
      }
      return new Response(JSON.stringify({
        titleHtml: 'Habr Article',
        textHtml: '<p>Body</p>',
        author: { alias: 'author' },
        timePublished: '2025-01-01T00:00:00Z',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;

    const ctx = abortedCtx('https://habr.com/ru/articles/123456/', '<html></html>', fetcher, ctl.signal);
    await expect(habr.extract(ctx, OPTS, noop)).rejects.toThrow(/Cancelled|Abort/i);
  });

  it('aborts GitHub repo digest immediately when signal is aborted', async () => {
    const ctl = new AbortController();
    ctl.abort(new DOMException('Cancelled', 'AbortError'));
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    const ctx = abortedCtx('https://github.com/owner/repo', '<html></html>', fetcher, ctl.signal);
    await expect(github.extract(ctx, { ...OPTS, mode: 'digest' }, noop)).rejects.toThrow(/Cancelled|Abort/i);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
