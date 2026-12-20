export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve,reject) => {
  if(signal?.aborted){reject(signal.reason);return;}
  const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(signal?.reason);};
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
  signal?.addEventListener('abort',abort,{once:true});
});

export class HttpError extends Error {
  constructor(public status: number, url: string) {
    super(`HTTP ${status}`);
    this.name = 'HttpError';
    this.cause = url;
  }
}

/** Сайт ограничил запросы (429, а для некоторых площадок 403) или исчерпан лимит API. Повторять сразу нельзя. */
export class RateLimitError extends Error {
  constructor(
    public status: number,
    /** Сколько сайт просит подождать (Retry-After), если сказал. */
    public retryAfterMs: number | null = null,
    /** Когда лимит обнулится (метка времени, мс), если известно (GitHub). */
    public resetAt: number | null = null,
  ) {
    super(`HTTP ${status}`);
    this.name = 'RateLimitError';
  }
}

/** Адаптер остановился на паузе: что-то уже скачано и лежит в кэше, продолжить можно по кнопке. */
export class PausedError extends Error {
  constructor(message: string, public done: number, public total: number, public retryAt: number | null = null, public skippable = false) {
    super(message);
    this.name = 'PausedError';
  }
}

/** Retry-After: секунды или дата HTTP. */
export function parseRetryAfter(v: string | null | undefined, now = Date.now()): number | null {
  if (!v) return null;
  const n = Number(v);
  if (Number.isFinite(n)) return Math.max(0, n * 1000);
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : Math.max(0, t - now);
}

export interface FetchOpts {
  tries?: number;
  baseDelay?: number;
  /** Maximum time for one request attempt; each safe retry receives a fresh deadline. */
  timeoutMs?: number;
  signal?:AbortSignal;
  /** Дополнительные коды, которые на этой площадке означают блокировку (4PDA: 403). */
  blockStatuses?: readonly number[];
}

const MAX_RETRY_DELAY_MS=30_000;
/** Exponential backoff with bounded 50–150% jitter. Exported for deterministic
 * policy tests; production callers use Math.random(). */
export function retryDelayMs(attempt:number,baseDelay:number,random=Math.random()):number{
  if(!Number.isSafeInteger(attempt)||attempt<1||!Number.isSafeInteger(baseDelay)||baseDelay<0||!Number.isFinite(random))
    throw new RangeError('Invalid retry delay');
  const ceiling=Math.min(MAX_RETRY_DELAY_MS,baseDelay*2**Math.min(attempt-1,31));
  const jitter=0.5+Math.max(0,Math.min(1,random));
  return Math.min(MAX_RETRY_DELAY_MS,Math.floor(ceiling*jitter));
}

/** Shared within a transport/context: independent adapters cannot collectively
 * exceed the host budget or immediately continue after a server rate limit.
 * A raw Response holds its slot through headers; getJSON/getText hold it through
 * body consumption. Browser restarts and other extension contexts are separate. */
const HOST_CONCURRENCY=4;
const DEFAULT_HOST_COOLDOWN_MS=30_000;
type HostBudget={active:number;waiters:Set<()=>void>;blockedUntil:number;status:number};
const hostBudgets=new WeakMap<typeof fetch,Map<string,HostBudget>>();
function hostBudget(f:typeof fetch,url:string):HostBudget|undefined{
  let host:string;
  try{const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol))return;host=parsed.hostname;}catch{return;}
  let budgets=hostBudgets.get(f);
  if(!budgets){budgets=new Map();hostBudgets.set(f,budgets);}
  const now=Date.now();
  for(const [key,budget] of budgets)if(!budget.active&&!budget.waiters.size&&budget.blockedUntil<=now)budgets.delete(key);
  let budget=budgets.get(host);
  if(!budget){budget={active:0,waiters:new Set(),blockedUntil:0,status:429};budgets.set(host,budget);}
  return budget;
}
function wakeHost(budget:HostBudget){for(const wake of budget.waiters)wake();}
async function acquireHost(budget:HostBudget,signal?:AbortSignal):Promise<()=>void>{
  for(;;){
    signal?.throwIfAborted();
    const remaining=budget.blockedUntil-Date.now();
    if(remaining>0)throw new RateLimitError(budget.status,remaining);
    if(budget.active<HOST_CONCURRENCY){
      budget.active++;
      return ()=>{budget.active--;wakeHost(budget);};
    }
    let wake!:()=>void;
    const available=new Promise<void>(resolve=>{wake=resolve;budget.waiters.add(wake);});
    try{await abortable(available,signal);}finally{budget.waiters.delete(wake);}
  }
}
function blockHost(budget:HostBudget|undefined,status:number,after:number|null){
  if(!budget)return;
  const until=Date.now()+(after??DEFAULT_HOST_COOLDOWN_MS);
  if(until>budget.blockedUntil){budget.blockedUntil=until;budget.status=status;wakeHost(budget);}
}

const retryable = (e: unknown) => {
  if (e instanceof HttpError) return e.status >= 500;
  if (e instanceof RateLimitError || e instanceof PausedError) return false;
  return !(e && typeof e === 'object' && 'name' in e && e.name === 'AbortError');
};

/**
 * fetch с повторами для 5xx и сетевых ошибок. 429 (и блокирующие коды) не повторяются: это сигнал остановиться,
 * иначе каждая следующая попытка только затягивает бан. Бросается RateLimitError, решать, ждать ли, — адаптеру.
 */
async function fetchRetryInternal<T>(f: typeof fetch, url: string, init: RequestInit = {}, opts: FetchOpts = {}, consume?: (response:Response,signal:AbortSignal)=>Promise<T>): Promise<Response|T> {
  const { tries = 4, baseDelay = 800, timeoutMs = 30_000, blockStatuses = [] } = opts;
  if (!Number.isSafeInteger(tries) || tries < 1) throw new RangeError('Invalid attempt count');
  if (!Number.isSafeInteger(baseDelay) || baseDelay < 0 || baseDelay > 300_000) throw new RangeError('Invalid retry base delay');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000) throw new RangeError('Invalid request timeout');
  const callerSignal=init.signal&&opts.signal&&init.signal!==opts.signal?AbortSignal.any([init.signal,opts.signal]):init.signal??opts.signal;
  const requestInit=callerSignal===init.signal?init:{...init,signal:callerSignal};
  const safe = /^(GET|HEAD)$/i.test(init.method ?? 'GET');
  let last: unknown;
  for (let i = 1; i <= tries; i++) {
    callerSignal?.throwIfAborted();
    const budget = hostBudget(f,url);
    const release = budget ? await acquireHost(budget,callerSignal??undefined) : undefined;
    const deadline = new AbortController();
    const timeout = setTimeout(() => deadline.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);
    const signal = callerSignal ? AbortSignal.any([callerSignal, deadline.signal]) : deadline.signal;
    try {
      signal.throwIfAborted();
      const res = await abortable(f(url, { credentials: 'include', ...requestInit, signal }), signal);
      callerSignal?.throwIfAborted();
      if (!res.ok || blockStatuses.includes(res.status)) {
        const after = parseRetryAfter(res.headers?.get?.('retry-after'));
        // No consumer will read this response. Release the stream before retrying.
        void res.body?.cancel?.().catch(() => {});
        if (res.status === 429 || blockStatuses.includes(res.status) || (res.status === 503 && after !== null)) {
          const effectiveDelay=after??(budget?DEFAULT_HOST_COOLDOWN_MS:null);
          blockHost(budget,res.status,effectiveDelay);
          throw new RateLimitError(res.status,effectiveDelay);
        }
        throw new HttpError(res.status, url);
      }
      return consume?await consume(res,signal):res;
    } catch (e) {
      last = e;
      callerSignal?.throwIfAborted();
      if (!safe || i === tries || !retryable(e)) break;
    } finally {
      clearTimeout(timeout);
      release?.();
    }
    await sleep(retryDelayMs(i,baseDelay),callerSignal??undefined);
  }
  throw last;
}

export async function fetchRetry(f: typeof fetch, url: string, init: RequestInit = {}, opts: FetchOpts = {}): Promise<Response> {
  return await fetchRetryInternal(f,url,init,opts) as Response;
}

export async function getJSON<T = any>(f: typeof fetch, url: string, opts: FetchOpts = {}): Promise<T> {
  return await fetchRetryInternal<T>(f,url,{headers:{Accept:'application/json'},signal:opts.signal},{tries:3,baseDelay:600,...opts},(res,signal)=>abortable(res.json() as Promise<T>,signal)) as T;
}

export async function getText(f: typeof fetch, url: string, encoding = 'utf-8', opts: FetchOpts = {}): Promise<string> {
  return await fetchRetryInternal<string>(f,url,{signal:opts.signal},opts,async(res,signal)=>new TextDecoder(encoding).decode(await abortable(res.arrayBuffer(),signal))) as string;
}

/**
 * Параллельная обработка списка с ограничением числа воркеров; порядок результатов сохраняется.
 * stopOn: ошибка, после которой новые элементы не берутся (уже запущенные доканчиваются), затем она пробрасывается.
 * Так одна 429 останавливает весь пул, а не получает ещё десяток запросов.
 */
export async function runPool<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
  delayMs = 0,
  stopOn: (e: unknown) => boolean = () => false,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  let stopped = false;
  let stop: unknown;
  const run = async () => {
    while (next < items.length && !stopped) {
      const i = next++;
      try {
        out[i] = await worker(items[i] as T, i);
      } catch (e) {
        if (stopped) return;
        stopped = true;
        stop = e;
        if (!stopOn(e)) throw e;
        return;
      }
      if (delayMs && next < items.length && !stopped) await sleep(delayMs * (0.5 + Math.random()));
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), items.length || 1) }, run));
  if (stopped) throw stop;
  return out;
}

/** A browser-message wait must also stop when the user aborts a network job.
 * The underlying promise may finish later; its result must not start a fetch. */
export async function abortable<T>(job:Promise<T>,signal?:AbortSignal):Promise<T>{
  if(!signal)return job;
  if(signal.aborted){void job.catch(()=>{});throw signal.reason;}
  let abort:()=>void=()=>{};
  try{return await Promise.race([job,new Promise<T>((_,reject)=>{
    abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});
  })]);}finally{signal.removeEventListener('abort',abort);}
}
