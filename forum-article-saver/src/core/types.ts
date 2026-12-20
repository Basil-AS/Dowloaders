import type { PageCache } from './page-cache';
export type Format = 'txt' | 'md' | 'json' | 'html' | 'toon';
export type Lang = 'ru' | 'en';
export type Theme = 'system' | 'light' | 'dark';
/** Картинки в тексте: ничего / только подпись / адрес. */
export type ImageMode = 'none' | 'alt' | 'url' | 'download';

/** Один комментарий / пост форума. level — глубина вложенности (0 = корень). */
export interface RepoFile {
  path: string;
  content: string;
}

export interface ResourceRef {
  id: string;
  kind: 'image' | 'attachment';
  name: string;
  /** Resolved destination or unavailable reference; never raw authentication metadata. */
  url: string;
  status?: 'saved' | 'unavailable' | 'reference';
  path?: string;
}
export type ResourceCollector = (url: string, name: string, kind: ResourceRef['kind']) => string;

export interface Item {
  html?: string;
  role?: 'user' | 'assistant';
  parentId?: string;
  branch?: boolean;
  id: string;
  /** Compact display-only alias; stable source IDs remain in `id` and `replyTo`. */
  displayId?: string;
  replyToLabel?: string;
  author: string;
  /** ISO-строка или '' */
  date: string;
  score: number | null;
  level: number;
  replyTo: string | null;
  text: string;
}

/** repo — дайджест репозитория, list — список (все issues / обсуждения): элементы нумерованы, ответы вложены. */
export type DocKind = 'article' | 'post' | 'topic' | 'repo' | 'list' | 'conversation';

/** [название, значение, extra]: extra=true показывается только в подробной шапке. */
export type Meta = [label: string, value: string, extra?: true];

/** Единая модель результата для всех площадок. */
export interface CacheStats { reused: number; downloaded: number }

export interface ParsedDoc {
  cacheStats?: CacheStats;
  /** ID материала на площадке (для шаблона имени файла). */
  id: string;
  site: string;
  kind: DocKind;
  title: string;
  url: string;
  meta: Meta[];
  /** Тело статьи/поста (для тем форумов — пусто). */
  body: string;
  bodyHtml?: string;
  resources?: ResourceRef[];
  items: Item[];
  /** Всего элементов на площадке (если известно) — для «собрано N из M». */
  totalItems: number | null;
  /** Заголовок списка элементов, если он не «Комментарии»/«Сообщения». */
  itemsTitle?: string;
  /** Только для kind='repo': структура каталогов и файлы. */
  tree?: string;
  files?: RepoFile[];
  warnings: string[];
}

export interface ExtractOptions {
  format: Format;
  lang: Lang;
  /** Для постраничных площадок: скачать последние N % (100 = всё). */
  percent: number;
  /** Скачивать комментарии (для статей/постов). */
  comments: boolean;
  /** 0 = без ограничения; иначе максимум уровней вложенности. */
  maxDepth: number;
  /** null = без фильтра. */
  minScore: number | null;
  links: boolean;
  images: ImageMode;
  attachments?: boolean;
  code: boolean;
  quotes: boolean;
  concurrency: number;
  delayMs: number;
  /** Режим площадки (GitHub: item / digest / issues / pulls / discussions). */
  mode?: string;
  /** Runtime-only collector injected by the common export pipeline. */
  collectResource?: ResourceCollector;
  /** Не докачивать: собрать документ из уже скачанного (после паузы). */
  partial?: boolean;
  forumCache?: boolean;
  /** После паузы: пропустить страницы, на которых сайт ограничил запросы, и качать остальные. */
  skip?: boolean;
  /** Пользователь сам нажал «Продолжить»: общий бан по сайту снимается. */
  resume?: boolean;
  github: GithubOptions;
}

export interface GithubOptions {
  state: 'all' | 'open' | 'closed';
  include: string;
  exclude: string;
  maxFileKb: number;
  maxItems: number;
}

export interface Progress {
  done: number;
  total: number;
  /** Идёт вынужденная пауза (мс): сайт попросил подождать. */
  waitMs?: number;
  /** Localized stage/item label; total=0 means unknown. */
  current?: string;
  /** 4PDA: verified pages, failures and current stage (no page content). */
  stage?: 'cache'|'download'|'parse';
  page?: number;
  failed?: number;
  pageError?: import('./export-failure').ExportFailureCode;
  httpStatus?:number;
}
export type ProgressFn = (p: Progress) => void;

/** Всё, что нужно адаптеру от окружения (удобно подменять в тестах). */
export interface Ctx {
  url: URL;
  doc: Document;
  fetch: typeof fetch;
  /** fetch через фоновую страницу (хост-права и токен GitHub); в тестах — тот же fetch. */
  bgFetch?: typeof fetch;
  /** Кэш докачки: то, что уже скачано, переживает паузу. */
  cache: ResumeCache;
  /** User cancellation of the current export. */
  signal?: AbortSignal;
  pageCache?: PageCache;
}

export interface ResumeCache {
  get<T>(key: string): T | undefined;
  has(key: string): boolean;
  set(key: string, value: unknown): void;
  delete(key: string): void;
  deletePrefix(prefix: string): void;
}

export interface SiteAdapter {
  id: string;
  name: string;
  kind: DocKind;
  /** Поддерживает «последние N %». */
  paged: boolean;
  hasComments: boolean;
  /** Режимы работы на этой странице (если их несколько) и режим по умолчанию. */
  modes?(ctx: Ctx): { list: string[]; def: string } | null;
  /** Заголовок для шапки popup и подсказки имени файла, если «заголовок вкладки» не подходит. */
  pageTitle?(ctx: Ctx): string | null;
  /** Запасной адаптер: используется, только если ни один конкретный не подошёл и это разрешено настройками. */
  fallback?: boolean;
  /** Opt-in ownership of a site/page family. If no specific adapter accepts
   * an owned page, do not misclassify it as a generic article. */
  owns?(ctx: Ctx): boolean;
  detect(ctx: Ctx): boolean;
  extract(ctx: Ctx, o: ExtractOptions, progress: ProgressFn): Promise<ParsedDoc>;
}

/** Shared conservative marketplace listing settings (legacy storage key: ozon); changes apply without a browser restart. */
export interface OzonOptions {
  /** Maximum durable waiting product-detail requests (not a per-session quota). */
  queueLimit: number;
  /** Number of candidates admitted from one listing scan message. */
  batchSize: number;
  /** Maximum simultaneous Ozon detail reads. */
  listingConcurrency?: number;
  /** Minimum interval between marketplace listing GET requests. */
  requestIntervalMs: number;
  /** Pause listing capture after this many consecutive extraction/network errors. */
  failureLimit: number;
}

export interface Settings {
  format: Format;
  lang: Lang | 'auto';
  theme: Theme;
  accent?: 'auto' | 'system' | 'browser' | 'preset' | 'custom';
  preset?: 'sage' | 'graphite' | 'slate' | 'lavender' | 'sand';
  customAccent?: string;
  /** На незнакомых сайтах выделять основной текст статьи. */
  generic: boolean;
  comments: boolean;
  maxDepth: number;
  minScore: number | null;
  percent: number;
  links: boolean;
  images: ImageMode;
  attachments?: boolean;
  code: boolean;
  quotes: boolean;
  metaHeader: boolean;
  concurrency: number;
  delayMs: number;
  filenameTemplate: string;
  history: boolean;
  forumCache?: boolean;
  github: GithubOptions;
  ozon: OzonOptions;
}

export interface HistoryEntry {
  ts: number;
  title: string;
  url: string;
  site: string;
  filename: string;
  count: number;
  format: Format;
}
