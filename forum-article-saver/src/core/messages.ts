import type { ExportFailureCode,ExportFailureDetail } from './export-failure';
import type { CacheStats, HistoryEntry } from './types';
import type { OzonFormat } from './ozon';
import type { OzonListingCandidate } from './ozon-listing';
import type { DocKind, ExtractOptions, Format, Progress, Theme } from './types';

export type Action = 'download' | 'copy';

export type Msg =
  | {type:'fas/fast-probe'|'fas/fast-flush'}
  | {type:'fas/quick-commerce';kind:import('./quick-commerce').QuickCommerceKind;lang:'ru'|'en'}
  | {type:'fas/fast-watch';session:Pick<import('./fast-listing').FastSession,'id'|'market'|'scopeHash'|'generation'>}
  | { type:'fas/exchange-rates'; currencies?:string[] }
  | { type:'fas/uae-queue-clear'|'fas/uae-listing-mode';market:import('./uae-marketplaces').UaeMarketId;sessionId:string;tabId?:number;enabled?:boolean }
  | { type:'fas/uae-read' }
  | { type:'fas/uae-listing-watch';market:import('./uae-marketplaces').UaeMarketId;sessionId:string;mode?:import('./uae-session-model').UaeCaptureMode }
  | { type:'fas/uae-listing-stop' }
  | { type:'fas/uae-fetch';market:import('./uae-marketplaces').UaeMarketId;url:string }
  | { type:'fas/uae-visited';market:'lavka';sessionId:string;product:import('./uae-marketplaces').UaeProduct }
  | { type:'fas/uae-candidates';market:import('./uae-marketplaces').UaeMarketId;sessionId:string;sourceUrl:string;candidates:import('./uae-marketplaces').UaeProduct[] }
  | { type:'fas/uae-start'|'fas/uae-add'|'fas/uae-stop'|'fas/uae-pause'|'fas/uae-resume'|'fas/uae-clear';market:import('./uae-marketplaces').UaeMarketId;tabId?:number;replace?:boolean;mode?:import('./uae-session-model').UaeCaptureMode }
  | {type:'fas/price-read';url:string}
  | { type:'fas/wb-read'; includeListing:boolean; watchId?:string; expand?:boolean; expected?:string }
  | { type:'fas/wb-copy'; format:OzonFormat }
  | { type: 'fas/ping' }
  | { type: 'fas/page-context' }
  | { type:'fas/run-status' }
  | { type:'fas/cancel-run';runId:string }
  | { type: 'fas/ali-read'; includeListing: boolean; watchId?: string; loadStore?:boolean }
  | { type: 'fas/ali-copy'; format: OzonFormat }
  | { type: 'fas/ali-details' }
  | { type: 'fas/ali-fetch'; url:string }
  | { type: 'fas/ali-rendered-read'; url:string }
  | { type: 'fas/debug-read' }
  | { type: 'fas/debug-clear' }
  | { type:'fas/diagnostic'; diagnostic:import('./diagnostics').DiagnosticInput }
  | { type: 'fas/ozon-read'; watchId?: string; expand?:boolean }
  | { type: 'fas/ozon-rendered-read';url:string }
  | { type: 'fas/ozon-seller-read' }
  | { type: 'fas/ozon-copy'; format: OzonFormat }
  | { type: 'fas/ozon-details' }
  | { type: 'fas/ozon-listing-watch'; sessionId: string }
  | { type: 'fas/ozon-listing-stop' }
  | { type: 'fas/ozon-listing-fetch'; url: string }
  | { type: 'fas/ozon-listing-candidates'; sessionId: string; sourceUrl: string; candidates: OzonListingCandidate[] }
  | { type: 'fas/detect'; fallback: boolean }
  | { type: 'fas/run'; action: Action; opts: ExtractOptions; template: string; metaHeader: boolean; fallback: boolean; theme: Theme; recordHistory?: boolean; mobile?:boolean; detached?:boolean }
  | { type: 'fas/progress'; progress: Progress; runId?:string }
  /** Запрос к API GitHub через фон: хост-права и токен есть только у фона. */
  /** Перед каждым запросом к сайту: общая очередь и общий бан для всех вкладок (clear — пользователь сам продолжил). */
  | { type: 'fas/gate'; host: string; clear?: boolean; checkOnly?:boolean }
  | { type: 'fas/ban'; host: string; status: number; retryAfterMs: number | null }
  /** Состояние сохранения во вкладке: нужно, чтобы закрытый и снова открытый popup не терял паузу. */
  | { type: 'fas/phase'; phase: TabPhase }
  | { type: 'fas/state'; tabId: number }
  | { type: 'fas/work' }
  | { type:'fas/work-cancel'; tabId:number; runId:string }
  | { type:'fas/work-clear' }
  | { type: 'fas/history-add'; entry: HistoryEntry }
  | { type: 'fas/recent-web-tab' }
  | { type: 'fas/fetch'; url: string; method?: string; headers?: Record<string, string>; body?: string };

export interface GateReply {
  waitMs: number;
  ban: { until: number; status: number } | null;
}

export type TabPhase = { site?: string; runId?:string; adapter?:string; startedAt?:number; updatedAt?:number; forumCache?:boolean; topicKey?:string; platform?:'android'|'desktop'; command?:Action } & (
  | ({ kind: 'run' } & Partial<Progress>)
  | { kind: 'paused'; action: Action; done: number; total: number; skippable: boolean; text: string;httpStatus?:number }
  | { kind: 'ready'; filename: string; inboxId?:string }
  | { kind: 'done'; warning?:boolean }
  | { kind: 'cancelled'; text:string }
  | { kind: 'failed'; text: string; reason?:ExportFailureCode; detail?:ExportFailureDetail });

export interface RecordingSummary {active:boolean;count:number;paused:boolean;error:boolean;pending:number;failed:number;mode?:'listing_only'}
export type FastCollections=Partial<Record<import('./marketplaces').MarketId,RecordingSummary&{id:string;mode:'listing_only'}>>;
export type FullCollections=Partial<Record<import('./marketplaces').MarketId,Omit<RecordingSummary,'mode'>&{id:string;mode:'full';products:number;sellers:number}>>;
export interface WorkOverview {
  fastCollections?:FastCollections;
  fullCollections?:FullCollections;
  marketplace: (import('./active-work').MarketplaceWork & {id:number})[];
  recordings: { ozon: number; ali: number; wb:number };
  pauses: { ozon: boolean; ali: boolean; wb:boolean };
  sessions: Record<'ozon'|'ali'|'wb',RecordingSummary|null> & Partial<Record<import('./uae-marketplaces').UaeMarketId,RecordingSummary|null>>;
  tabs: {tabId:number;phase:TabPhase}[];
}

export interface BgFetchResult {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface PageContext {origin:string;marketplace:import('./marketplaces').MarketId|null;ozonListing?:import('./ozon-listing').OzonListingType|null;ozonListingCount?:number}

export interface DetectResult {
  id: string;
  /** Режимы страницы (GitHub) и режим по умолчанию. */
  modes?: string[];
  defaultMode?: string;
  /** Как показывать площадку: для универсального адаптера это хост страницы. */
  label: string;
  kind: DocKind;
  title: string;
  paged: boolean;
  hasComments: boolean;
}

export interface RunResult {
  cacheStats?: CacheStats;
  ok: boolean;
  cancelled?:boolean;
  error?: string;
  /** Страница не поддерживается — не ошибка загрузки (нужно для «Все вкладки»). */
  unsupported?: boolean;
  /** Сайт ограничил запросы: скачанное сохранено, продолжить можно позже. */
  paused?: { done: number; total: number; skippable?: boolean };
  site?: string;
  title?: string;
  url?: string;
  filename?: string;
  format?: Format;
  count?: number;
  /** Чего «count» штук: файлов (репозиторий), сообщений, элементов списка или комментариев. */
  unit?: 'files' | 'posts' | 'items' | 'comments';
  /** Firefox Android: user must tap a real download link on the source page. */
  manualDownload?: boolean;
  inboxId?:string;
  started?:boolean;
  /** Explicit caveats: partial API or size-excluded files. */
  warnings?: string[];
  /** Только для action=copy */
  text?: string;
}

export const CONTENT_FILE = '/content-scripts/extract.js';

