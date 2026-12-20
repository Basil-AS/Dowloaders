import type { ExtractOptions, GithubOptions, OzonOptions, Settings } from './types';
import { resolveLang } from './i18n';

export const DEFAULT_SETTINGS: Settings = {
  format: 'txt',
  lang: 'auto',
  theme: 'system',
  accent: 'preset',
  preset: 'sage',
  customAccent: '#426d61',
  generic: true,
  comments: true,
  maxDepth: 0,
  minScore: null,
  percent: 100,
  links: true,
  images: 'alt',
  attachments: false,
  code: true,
  quotes: false,
  metaHeader: false,
  concurrency: 5,
  delayMs: 150,
  filenameTemplate: '{date} - [{site}] - {title}',
  history: true,
  forumCache: false,
  github: { state: 'all', include: '', exclude: '', maxFileKb: 100, maxItems: 1000 },
  ozon: { queueLimit: 10000, batchSize: 256, listingConcurrency: 4, requestIntervalMs: 1800, failureLimit: 3 },
};

function palette(value: unknown): Settings['preset'] {
  if(value==='sage'||value==='graphite'||value==='slate'||value==='lavender'||value==='sand')return value;
  return undefined;
}

export const MAX_HISTORY = 50;

/** Раньше настройка была true/false: true → адрес, false → подпись. */
function imageMode(v: unknown): Settings['images'] {
  if (v === true) return 'url';
  if (v === false) return 'alt';
  return v === 'none' || v === 'alt' || v === 'url' || v === 'download' ? v : DEFAULT_SETTINGS.images;
}

function sanitizeGithub(g: Partial<GithubOptions> | undefined): GithubOptions {
  const d = DEFAULT_SETTINGS.github;
  const num = (v: unknown, def: number, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
  };
  return {
    state: g?.state === 'open' || g?.state === 'closed' ? g.state : 'all',
    include: String(g?.include ?? d.include).slice(0, 4000),
    exclude: String(g?.exclude ?? d.exclude).slice(0, 4000),
    maxFileKb: num(g?.maxFileKb, d.maxFileKb, 1, 5000),
    maxItems: num(g?.maxItems, d.maxItems, 10, 5000),
  };
}

function sanitizeOzon(value: Partial<OzonOptions> | undefined): OzonOptions {
  const d = DEFAULT_SETTINGS.ozon;
  const bounded = (input: unknown, fallback: number, min: number, max: number) => {
    if (input === null || input === undefined || input === '') return fallback;
    const n = Number(input);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  // Migrate the previous default queue/batch combination. Explicit
  // non-default limits and pacing survive settings imports and upgrades.
  const legacyDefaults=value?.queueLimit===192&&value?.batchSize===24;
  const queueLimit = bounded(legacyDefaults?d.queueLimit:value?.queueLimit, d.queueLimit, 48, 10000);
  return {
    queueLimit,
    batchSize: Math.min(queueLimit, bounded(legacyDefaults?d.batchSize:value?.batchSize, d.batchSize, 8, 512)),
    listingConcurrency: bounded(legacyDefaults&&value?.listingConcurrency===2?d.listingConcurrency:value?.listingConcurrency, d.listingConcurrency??4, 1, 4),
    // Never disable throttling, even with malformed imported settings.
    requestIntervalMs: bounded(value?.requestIntervalMs, d.requestIntervalMs, 1200, 10000),
    failureLimit: bounded(value?.failureLimit, d.failureLimit, 1, 5),
  };
}

/** Приводит значения к допустимым диапазонам (защита от кривого импорта / ручной правки). */
export function sanitizeSettings(s: Partial<Settings>): Settings {
  const d = DEFAULT_SETTINGS;
  const num = (v: unknown, def: number, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
  };
  return {
    ...d,
    ...s,
    format: (['txt', 'md', 'json', 'html', 'toon'] as const).includes(s.format as never) ? (s.format as Settings['format']) : d.format,
    lang: (['auto', 'ru', 'en'] as const).includes(s.lang as never) ? (s.lang as Settings['lang']) : d.lang,
    theme: (['system', 'light', 'dark'] as const).includes(s.theme as never) ? (s.theme as Settings['theme']) : d.theme,
    accent: ['auto','system','browser','preset','custom'].includes(s.accent ?? '') ? s.accent : d.accent,
    preset: palette(s.preset) ?? palette(s.accent) ?? d.preset,
    customAccent: typeof s.customAccent === 'string' && /^#[a-f0-9]{6}$/i.test(s.customAccent) ? s.customAccent : d.customAccent,
    generic: s.generic ?? d.generic,
    // раньше было true/false: true → адрес, false → подпись
    images: imageMode(s.images),
    attachments: s.attachments === true,
    forumCache: s.forumCache === true,
    maxDepth: num(s.maxDepth, d.maxDepth, 0, 50),
    minScore: s.minScore == null || (s.minScore as unknown) === '' ? null : num(s.minScore, 0, -100000, 100000),
    percent: num(s.percent, d.percent, 1, 100),
    concurrency: num(s.concurrency, d.concurrency, 1, 8),
    delayMs: num(s.delayMs, d.delayMs, 0, 5000),
    filenameTemplate: (s.filenameTemplate ?? '').trim() || d.filenameTemplate,
    github: sanitizeGithub(s.github),
    ozon: sanitizeOzon(s.ozon),
  };
}

export function toExtractOptions(s: Settings, over: Partial<ExtractOptions> = {}): ExtractOptions {
  return {
    format: s.format,
    lang: resolveLang(s.lang),
    percent: s.percent,
    comments: s.comments,
    maxDepth: s.maxDepth,
    minScore: s.minScore,
    links: s.links,
    images: s.images,
    attachments: s.attachments,
    forumCache: s.forumCache,
    code: s.code,
    quotes: s.quotes,
    concurrency: s.concurrency,
    delayMs: s.delayMs,
    github: s.github,
    ...over,
  };
}

