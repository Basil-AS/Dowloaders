import {encodeToon} from './toon-export';
import { codeFence } from './code-fence';
import { escapeHtml } from './rich-html';
import type { ExtractOptions, Format, Item, Lang, Meta, ParsedDoc } from './types';
import { t } from './i18n';

/** Форматы в порядке показа в интерфейсе. */
export const FORMATS: [Format, string][] = [
  ['txt', 'TXT'],
  ['md', 'Markdown'],
  ['json', 'JSON'],
  ['toon', 'TOON'],
  ['html', 'HTML'],
];
export const FORMAT_LABEL = Object.fromEntries(FORMATS) as Record<Format, string>;

export const EXT: Record<Format, string> = { txt: 'txt', md: 'md', json: 'json', html: 'html', toon: 'toon' };
export const MIME: Record<Format, string> = {
  txt: 'text/plain;charset=utf-8',
  md: 'text/markdown;charset=utf-8',
  json: 'application/json;charset=utf-8',
  html: 'text/html;charset=utf-8',
  toon: 'text/toon;charset=utf-8',
};

const p2 = (n: number) => String(n).padStart(2, '0');
const ISO = /^\d{4}-\d\d-\d\dT/;

/** «2024-05-01 10:00» вместо длинной локализованной даты; внутри одного дня повторно — только «10:00». */
export function stamp(iso: string, prevDay = ''): { text: string; day: string } {
  const d = new Date(iso);
  if (!iso || isNaN(d.getTime())) return { text: iso, day: '' };
  const day = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const time = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  return { text: day === prevDay ? time : `${day} ${time}`, day };
}

const shortValue = (v: string) => (ISO.test(v) ? stamp(v).text : v);
const score = (n: number | null) => (n == null || n === 0 ? '' : n > 0 ? `+${n}` : String(n));

/** Шапка: адрес и одна строка основных полей; в подробном режиме — все поля. */
function headLines(doc: ParsedDoc, detailed: boolean, lang: Lang, now: Date): string[] {
  const rows = doc.meta.filter((m): m is Meta => detailed || !m[2]).map(([k, v]) => `${k}: ${shortValue(v)}`);
  if (detailed) rows.push(`${t(lang, 'h_exported')}: ${stamp(now.toISOString()).text}`);
  return [doc.url, ...(rows.length ? [rows.join(' | ')] : [])];
}

function listTitle(doc: ParsedDoc, lang: Lang): string {
  const name = doc.itemsTitle ?? t(lang, doc.kind === 'topic' ? 'h_posts' : 'h_comments');
  // в списках (issues, обсуждения) считаем сами записи, а не вложенные в них комментарии
  const n = doc.kind === 'list' ? doc.items.filter(i => i.level === 0).length : doc.items.length;
  const partial = doc.totalItems != null && doc.totalItems !== n;
  return partial ? `${name} ${t(lang, 'h_collected', { n, m: doc.totalItems! })}` : `${name} ${n}`;
}

/** Строка-заголовок элемента. Номер печатаем только у тем форумов (на него ссылаются «→N»); в деревьях вложенность — это «>». */
function itemHead(it: Item, numbered: boolean, prevDay: { v: string }): string {
  const parts: string[] = [];
  if (numbered && it.id) parts.push(it.displayId ?? it.id);
  parts.push(it.author || '—');
  if (it.date) {
    const st = stamp(it.date, prevDay.v);
    if (st.day) prevDay.v = st.day;
    parts.push(st.text);
  }
  const sc = score(it.score);
  if (sc) parts.push(sc);
  if (numbered && it.replyTo) parts.push(`→${it.replyToLabel ?? it.replyTo}`);
  return `${'>'.repeat(it.level)}${it.level ? ' ' : ''}${parts.join(' ')}`;
}

/** Внутри комментариев пустые строки между абзацами — лишние токены. */
const tight = (s: string) => s.replace(/\n{2,}/g, '\n');

/** Адрес своего сайта в ссылках заменяем на «/путь» — база объявляется один раз в шапке. */
export function relativize(text: string, pageUrl: string): { text: string; base: string | null } {
  let host: string;
  let origin: string;
  try {
    const u = new URL(pageUrl);
    host = u.hostname.replace(/^www\./, '');
    origin = u.origin;
  } catch {
    return { text, base: null };
  }
  const re = new RegExp(`https?://(?:www\\.)?${host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=/)`, 'g');
  let n = 0;
  const out = text.replace(re, () => (n++, ''));
  return n > 1 ? { text: out, base: origin } : { text, base: null }; // одна ссылка — выигрыша нет
}

const LANG: Record<string, string> = { ts: 'ts', tsx: 'tsx', js: 'js', jsx: 'jsx', py: 'python', rs: 'rust', go: 'go', java: 'java', kt: 'kotlin', rb: 'ruby', php: 'php', c: 'c', h: 'c', cpp: 'cpp', cs: 'csharp', sh: 'bash', md: 'markdown', json: 'json', yml: 'yaml', yaml: 'yaml', toml: 'toml', html: 'html', css: 'css', sql: 'sql', swift: 'swift' };

function repoBlocks(doc: ParsedDoc, lang: Lang, md: boolean): string[] {
  const out: string[] = [];
  if (doc.tree) {
    const fence = md ? codeFence(doc.tree) : '';
    out.push(md ? `## ${t(lang, 'h_structure')}\n${fence}\n${doc.tree}\n${fence}` : `${t(lang, 'h_structure')}:\n${doc.tree}`);
  }
  for (const f of doc.files ?? []) {
    if (md) {
      const fc = codeFence(f.content);
      out.push(`## ${f.path}\n${fc}${LANG[f.path.split('.').pop()?.toLowerCase() ?? ''] ?? ''}\n${f.content}${f.content.endsWith('\n') ? '' : '\n'}${fc}`);
    } else out.push(`=== FILE: ${f.path} ===\n${f.content}`); // не «###»: в самих файлах (Markdown) такие строки обычны
  }
  return out;
}

function render(doc: ParsedDoc, o: ExtractOptions, detailed: boolean, now: Date, md: boolean): string {
  const numbered = doc.kind === 'topic' || doc.kind === 'list';
  const rest: string[] = [];
  if (doc.body) rest.push(doc.body);
  if (doc.kind === 'repo') rest.push(...repoBlocks(doc, o.lang, md));
  else if (doc.items.length || doc.kind !== 'topic') rest.push(md ? `## ${listTitle(doc, o.lang)}` : listTitle(doc, o.lang));
  const day = { v: '' };
  for (const it of doc.items) {
    const h = itemHead(it, numbered, day);
    rest.push(`${md ? `**${h}**` : h}${it.branch ? ' [alternative]' : ''}\n${doc.kind === 'conversation' ? it.text : tight(it.text)}`);
  }
  // в дайджесте репозитория содержимое файлов остаётся дословным: ссылки внутри кода и документации менять нельзя
  const joined = rest.join('\n\n');
  const { text: body, base } = (doc.kind === 'repo' || doc.kind === 'conversation' || doc.resources?.length) ? { text: joined, base: null } : relativize(joined, doc.url);
  const head = [md ? `# ${doc.title}` : doc.title, ...headLines(doc, detailed, o.lang, now)];
  if (base) head.push(t(o.lang, 'h_base', { base }));
  const out = [head.join('\n'), body];
  if (doc.warnings.length) out.push(`${t(o.lang, 'h_warnings')}: ${doc.warnings.join('; ')}`);
  return out.filter(Boolean).join('\n\n') + '\n';
}

/** JSON без отступов и без пустых полей: те же данные, заметно меньше токенов. */
function toJson(doc: ParsedDoc, now: Date): string {
  const items = doc.items.map(({ id, author, date, score, level, replyTo, text, html, role, parentId, branch }) => ({
    id, author, ...(date && { date }), ...(score != null && score !== 0 && { score }), ...(level && { level }), ...(replyTo && { replyTo }), text, ...(html && {html}), ...(role && {role}), ...(parentId && {parentId}), ...(branch && {branch}),
  }));
  const meta = Object.fromEntries(doc.meta.map(([k, v]) => [k, v]));
  return JSON.stringify({ title: doc.title, url: doc.url, kind: doc.kind, meta, ...(doc.body && { body: doc.body }), ...(doc.tree && { tree: doc.tree }), ...(doc.files && { files: doc.files }), ...(doc.bodyHtml && {bodyHtml:doc.bodyHtml}), ...(doc.resources?.length && {resources:doc.resources}), items, ...(doc.warnings.length && { warnings: doc.warnings }), exportedAt: now.toISOString() });
}

function renderHtml(doc: ParsedDoc, o: ExtractOptions): string {
  const e=escapeHtml;
  const blocks=[doc.bodyHtml??(doc.body?'<pre>'+e(doc.body)+'</pre>':'')];
  if(doc.kind==='repo')blocks.push(...repoBlocks(doc,o.lang,false).map(s=>'<pre>'+e(s)+'</pre>'));
  for(const i of doc.items)blocks.push('<article><h2>'+e(i.author+(i.branch?' [alternative]':'')+(i.date?' · '+i.date:''))+'</h2>'+(i.html??'<pre>'+e(i.text)+'</pre>')+'</article>');
  if(doc.warnings.length)blocks.push('<p>'+e(doc.warnings.join('; '))+'</p>');
  return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+e(doc.title)+'</title><style>body{max-width:900px;margin:2rem auto;padding:0 1rem;font:16px/1.6 system-ui}article{border-top:1px solid #aaa;margin-top:1.5rem}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#eee;color:#222;padding:1rem}table{border-collapse:collapse}td,th{border:1px solid #aaa;padding:.4rem}img{max-width:100%}a{overflow-wrap:anywhere}</style></head><body><h1>'+e(doc.title)+'</h1><p>'+e(doc.url)+'</p>'+blocks.join('\n')+'</body></html>';
}
export function formatDoc(doc: ParsedDoc, o: ExtractOptions, opts: { detailed?: boolean; now?: Date } = {}): string {
  const now = opts.now ?? new Date();
  const detailed = opts.detailed ?? false;
  if (o.format === 'toon') return encodeToon({...doc,exportedAt:now.toISOString(),exportCounts:{items:doc.items.length,sourceTotal:doc.totalItems,files:doc.files?.length??0,resources:doc.resources?.length??0}});
  if (o.format === 'html') return renderHtml(doc,o);
  return o.format === 'json' ? toJson(doc, now) : render(doc, o, detailed, now, o.format === 'md');
}

/** Фильтры, одинаковые для всех площадок: глубина и минимальный рейтинг (вместе с поддеревом). */
export function applyFilters(doc: ParsedDoc, o: Pick<ExtractOptions, 'maxDepth' | 'minScore'>): ParsedDoc {
  if (doc.kind === 'conversation' || (!o.maxDepth && o.minScore == null)) return doc;
  const items: Item[] = [];
  let dropBelow: number | null = null;
  for (const it of doc.items) {
    if (dropBelow != null) {
      if (it.level > dropBelow) continue;
      dropBelow = null;
    }
    if (o.maxDepth && it.level >= o.maxDepth) continue;
    if (o.minScore != null && it.score != null && it.score < o.minScore) {
      dropBelow = it.level;
      continue;
    }
    items.push(it);
  }
  return { ...doc, items };
}
