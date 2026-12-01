import { archiveZip, resourceRegistry, resolveResources } from './resources';
import type { Ctx, ExtractOptions, ParsedDoc, ProgressFn, SiteAdapter } from './types';
import { applyFilters, EXT, formatDoc, MIME } from './format';
import { buildFilename } from './filename';

export interface RunOutput {
  doc: ParsedDoc;
  text: string;
  filename: string;
  archive?: Blob;
}

/** Хост без www/old/new — как сайт показывается в интерфейсе и в имени файла. */
export const hostLabel = (u: URL | Location) => u.hostname.replace(/^(www|old|new)\./, '');

export function pickAdapter(adapters: SiteAdapter[], ctx: Ctx, opts: { fallback?: boolean } = {}): SiteAdapter | undefined {
  const allowFallback = opts.fallback ?? true;
  return adapters.find(a => {
    if (a.fallback && !allowFallback) return false;
    try {
      return a.detect(ctx);
    } catch {
      return false;
    }
  });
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
  const registry = resourceRegistry(ctx.url);
  const raw = await adapter.extract(ctx, { ...o, collectResource: registry.collect }, progress);
  const result = await resolveResources(applyFilters(raw, o), registry, ctx.url, ctx.fetch, download);
  const doc = result.doc;
  const text = formatDoc(doc, o, { detailed: metaHeader, now });
  const filename = buildFilename(template, { title: doc.title, site: doc.site, count: doc.items.length, id: doc.id, now }, EXT[o.format]);
  if (result.entries.length) {
    const archive = archiveZip([{name:filename,data:new TextEncoder().encode(text)},...result.entries]);
    return {doc,text,filename:filename.replace(/\.[^.]+$/,'.zip'),archive};
  }
  return { doc, text, filename };
}

export function saveBlob(text: string | Blob, filename: string, format: ExtractOptions['format'], doc: Document = document): void {
  const blob = typeof text === 'string' ? new Blob([text], { type: MIME[format] }) : text;
  const a = Object.assign(doc.createElement('a'), { href: URL.createObjectURL(blob), download: filename });
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
