import { archiveZip, resourceRegistry, resolveResources } from './resources';
import type { Ctx, ExtractOptions, ParsedDoc, ProgressFn, SiteAdapter } from './types';
import { applyFilters, EXT, formatDoc, MIME } from './format';
import { buildFilename } from './filename';
import { isFirefoxAndroid } from './platform';
import { showMobileDownload } from './mobile-download';

export interface RunOutput {
  doc: ParsedDoc;
  text: string;
  filename: string;
  archive?: Blob;
}

/** Хост без www/old/new — как сайт показывается в интерфейсе и в имени файла. */
export const hostLabel = (u: URL | Location) => u.hostname.replace(/^(www|old|new)\./, '');

export function pickAdapter(adapters: SiteAdapter[], ctx: Ctx, opts: { fallback?: boolean } = {}): SiteAdapter | undefined {
  const matches = (a: SiteAdapter) => {
    try { return a.detect(ctx); } catch { return false; }
  };
  const specific = adapters.find(a => !a.fallback && matches(a));
  if (specific) return specific;
  if (opts.fallback === false) return undefined;
  // Do not silently extract a random teaser from an unsupported owned page.
  const owned = adapters.some(a => {
    if (a.fallback || !a.owns) return false;
    try { return a.owns(ctx); } catch { return true; }
  });
  return owned ? undefined : adapters.find(a => a.fallback && matches(a));
}

/** Один и тот же конвейер для всех площадок: extract → фильтры → формат → имя файла. */
export async function runAdapter(
  adapter: SiteAdapter,
  ctx: Ctx,
  o: ExtractOptions,
  progress: ProgressFn,
  template: string,
  metaHeader: boolean,
  now = new Date(),
  download = false,
): Promise<RunOutput> {
  ctx.signal?.throwIfAborted();
  const registry = resourceRegistry(ctx.url);
  const raw = await adapter.extract(ctx, { ...o, collectResource: registry.collect }, progress);
  ctx.signal?.throwIfAborted();
  const result = await resolveResources(applyFilters(raw, o), registry, ctx.url, ctx.fetch, download,ctx.signal);
  ctx.signal?.throwIfAborted();
  const doc = result.doc;
  const text = formatDoc(doc, o, { detailed: metaHeader, now });
  const filename = buildFilename(template, { title: doc.title, site: doc.site, count: doc.items.length, id: doc.id, now }, EXT[o.format]);
  if (result.entries.length) {
    const archive = archiveZip([{name:filename,data:new TextEncoder().encode(text)},...result.entries]);
    return {doc,text,filename:filename.replace(/\.[^.]+$/,'.zip'),archive};
  }
  return { doc, text, filename };
}

/**
 * On Firefox Android, synthetic clicks can silently drop downloads after an
 * async export. True return value means the user must tap the prepared link.
 */
export function saveBlob(
  text: string | Blob, filename: string, format: ExtractOptions['format'],
  doc: Document = document,
): boolean {
  const blob = typeof text === 'string' ? new Blob([text], { type: MIME[format] }) : text;
  if (isFirefoxAndroid(doc.defaultView?.navigator.userAgent ?? '')) {
    showMobileDownload(blob, filename, doc, typeof text === 'string' ? text : undefined);
    return true;
  }
  const link = doc.createElement('a');
  const urls = doc.defaultView?.URL ?? URL;
  link.href = urls.createObjectURL(blob);
  link.download = filename;
  (doc.body ?? doc.documentElement).append(link);
  link.click();
  link.remove();
  setTimeout(() => urls.revokeObjectURL(link.href), 10_000);
  return false;
}
