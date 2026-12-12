import { forumScope, type PageMeta, type PageSnapshot } from '../core/page-cache';
import type { ImageMode, Item, Meta, ParsedDoc, ResumeCache, SiteAdapter } from '../core/types';
import { fetchRetry, HttpError, PausedError, RateLimitError, runPool } from '../core/http';
import { domToText } from '../core/html';
import { t, tFor } from '../core/i18n';
import { ExportReadError, type ExportFailureCode } from '../core/export-failure';

const LINK_TITLE = 'Ссылка на это сообщение';
/** Предел параллелизма и пауза между запросами: выше этого 4PDA отвечает 429. */
const SAFE_CONCURRENCY = 3;
const SAFE_DELAY_MS = 400;
const DEFAULT_PER_PAGE = 20;
const MAX_PER_PAGE = 200;
const TEMP_LIMIT = 64 * 1024 * 1024;
const TEMP_TTL = 30 * 60_000;
const CACHE_TIMEOUT = 10_000;
const PAGE_TIMEOUT = 30_000;

class PageBufferLimitError extends ExportReadError {constructor(message:string){super('BUFFER_LIMIT',message);}}
/** Only pages not safely persisted need this per-tab, per-topic fallback.
 * The short-lived LRU is not a complete export store (128 entries).
 */
class TemporaryPages {
  readonly pages = new Map<number, string>();
  bytes = 0;
  touched = Date.now();
  constructor(readonly prefix: string) {}
  set(page: number, html: string, ru: boolean) {
    const next = this.bytes - (this.pages.get(page)?.length ?? 0) * 2 + html.length * 2;
    if (next > TEMP_LIMIT) throw new PageBufferLimitError(ru
      ? '4PDA: временный буфер заполнен. Освободите постоянный кэш или выберите меньший диапазон.'
      : '4PDA: temporary buffer full. Free persistent cache space or select a smaller range.');
    this.bytes = next; this.pages.set(page, html); this.touched = Date.now();
  }
  clear() { this.pages.clear(); this.bytes = 0; }
}
const buffers = new WeakMap<ResumeCache, TemporaryPages>();
function temporaryPages(cache: ResumeCache, prefix: string) {
  let b = buffers.get(cache);
  if (!b || b.prefix !== prefix || Date.now() - b.touched > TEMP_TTL) {
    b = new TemporaryPages(prefix); buffers.set(cache,b);
  }
  b.touched = Date.now();
  return b;
}
async function boundedCache<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([request,new Promise<T>((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('4PDA cache timed out')),CACHE_TIMEOUT);
    })]);
  } finally {clearTimeout(timer);}
}
// Metadata may describe enormous, valid topics; the actual extraction remains bounded.
export const MAX_4PDA_PAGES = 1_000_000;
export const MAX_4PDA_EXPORT_PAGES = 10_000;

// Mobile skin: div[data-post] / .post_header / .post_body / .post_date /
// .post_nick. Verified against the public ForPDA TopicParser and TopicBodyParser.
const POST_ROOT='table.ipbtable[data-post],div[data-post]';
const inPost=(node:Element):boolean=>!!node.closest(POST_ROOT);
const mobilePost=(el:Element)=>el.tagName.toLowerCase()==='div';
const postBody=(el:Element)=>mobilePost(el)?(el.querySelector('.post_header')?el.querySelector('.post_body'):null):el.querySelector('.postcolor');
const postRoots=(doc:Document)=>Array.from(doc.querySelectorAll(POST_ROOT)).filter(el=>
  /^\d+$/.test(el.getAttribute('data-post')??'')&&!el.parentElement?.closest(POST_ROOT)&&!!postBody(el));
const dateField=(el:Element)=>el.querySelector(mobilePost(el)?'.post_header .post_date':'td.row2[id^="ph-"][id$="-d2"]');
const mobilePage=(doc:Document)=>postRoots(doc).some(mobilePost);
function mobilePagination(doc:Document,url?:URL):{perPage:number;totalPages:number}|null{
  for(const nav of doc.querySelectorAll('.pagination')){
    if(inPost(nav))continue;
    const total=nav.textContent?.match(/(\d[\d \u00a0\u202f]*)\s*страниц/i);
    if(!total)continue;
    const totalPages=boundedPageCount(Number(total[1]!.replace(/\s/g,'')));
    if(totalPages===1)return {perPage:DEFAULT_PER_PAGE,totalPages};
    const sizes=new Set<number>();
    for(const a of nav.querySelectorAll('a[href]')){
      let u:URL;try{u=new URL(a.getAttribute('href')!,url??'https://4pda.to/forum/index.php');}catch{continue;}
      if(!/(^|\.)4pda\.(to|ru)$/.test(u.hostname)||!u.searchParams.has('showtopic')||url&&(u.origin!==url.origin||u.searchParams.get('showtopic')!==url.searchParams.get('showtopic')))continue;
      const label=a.textContent?.trim()??'';
      const n=/^\d+$/.test(label)?Number(label):/^(?:»|››|последняя)$/i.test(label)?totalPages:0;
      const raw=u.searchParams.get('st');
      if(!raw||!/^\d+$/.test(raw)||n<2||n>totalPages)continue;
      const size=Number(raw)/(n-1);
      if(!Number.isSafeInteger(size)||size<1||size>MAX_PER_PAGE)throw paginationError();
      sizes.add(size);
    }
    const current=Number(nav.querySelector('.pagecurrent')?.textContent?.trim());
    const st=url?.searchParams.get('st');
    if(st&&/^\d+$/.test(st)&&current>1&&current<=totalPages){
      const size=Number(st)/(current-1);
      if(Number.isSafeInteger(size)&&size>=1&&size<=MAX_PER_PAGE)sizes.add(size);
    }
    if(sizes.size>1)throw paginationError();
    if(sizes.size===1)return {perPage:[...sizes][0]!,totalPages};
    // An unverified page size could silently omit or duplicate posts.
    throw new ExportReadError('PAGINATION', '4PDA: mobile pagination has no verified page size',{layout:'mobile'});
  }
  return null;
}
function mobileCurrentPage(doc:Document,url:URL,perPage:number,totalPages:number):number|null{
  if(!mobilePage(doc))return null;
  const markers=Array.from(doc.querySelectorAll('.pagination .pagecurrent')).filter(el=>!inPost(el)).map(el=>Number(el.textContent?.trim()));
  const marker=markers[0];
  const st=url.searchParams.get('st');
  if(st!==null&&(!/^\d+$/.test(st)||Number(st)%perPage!==0))return null;
  const offset=st===null?null:Number(st)/perPage;
  if(marker!==undefined&&(!Number.isSafeInteger(marker)||marker<1||marker>totalPages||markers.some(n=>n!==marker)||offset!==null&&offset!==marker-1))return null;
  const page=marker!==undefined?marker-1:offset??(url.searchParams.has('view')||url.searchParams.has('p')?null:0);
  return page!==null&&Number.isSafeInteger(page)&&page>=0&&page<totalPages?page:null;
}
export function decodeForumHtml(bytes:ArrayBuffer,contentType:string|null):string{
  // 4PDA may return legacy Windows-1251, UTF-8, or a redirect/error page.
  const data=new Uint8Array(bytes);
  if(data[0]===0xef&&data[1]===0xbb&&data[2]===0xbf)return new TextDecoder('utf-8').decode(bytes);
  // Gecko can deny the constructor lookup performed by slice() on a
  // content-script response. Read the bounded prefix through a direct view.
  const prefix=new Uint8Array(bytes,0,Math.min(data.byteLength,8192));
  const head=new TextDecoder('windows-1251').decode(prefix);
  const charset=(contentType?.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]??
    head.match(/<meta\b[^>]*charset\s*=\s*["']?([\w-]+)/i)?.[1]??'').toLowerCase();
  if(/^(?:windows-1251|cp1251)$/.test(charset))return new TextDecoder('windows-1251').decode(bytes);
  if(/^(?:utf-8|utf8)$/.test(charset))return new TextDecoder('utf-8').decode(bytes);
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return new TextDecoder('windows-1251').decode(bytes);}
}
function emptyForumPage(doc:Document):ExportFailureCode{
  if(/captcha|access denied|too many requests|проверка безопасности|доступ ограничен/i.test(doc.title)||
    !!doc.querySelector('iframe[src*="captcha"],form[action*="captcha"]'))return 'VERIFICATION';
  if(doc.querySelector('.errorwrap'))return 'SITE_ERROR';
  return 'NO_POSTS';
}
const paginationError = (): Error => new Error(`4PDA pagination is invalid or exceeds ${MAX_4PDA_PAGES} pages`);

function boundedPageCount(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_4PDA_PAGES) throw paginationError();
  return value;
}

function pageCountFromOffset(raw: string, perPage: number): number {
  const offset = Number(raw);
  if (!Number.isSafeInteger(offset) || offset < 0) throw paginationError();
  return boundedPageCount(Math.floor(offset / perPage) + 1);
}

export function detectPagination(doc: Document,url?:URL): { perPage: number; totalPages: number } {
  const mobile=mobilePage(doc)||!!doc.querySelector('.topic_title_post')?mobilePagination(doc,url):null;
  if(mobile)return mobile;
  let perPage = DEFAULT_PER_PAGE;
  let totalPages = 1;
  for (const script of doc.querySelectorAll<HTMLScriptElement>('script:not([src])')) {
    if (inPost(script)) continue;
    const m = script.textContent?.match(/\bipb_pages_array\[[^\]]+\]\s*=\s*\[[^\]]*?,\s*(\d+)\s*,\s*(\d+)\s*\]/i);
    if (!m) continue;
    const parsedPerPage = Number(m[1]);
    if (!Number.isSafeInteger(parsedPerPage) || parsedPerPage < 1 || parsedPerPage > MAX_PER_PAGE) throw paginationError();
    perPage = parsedPerPage;
    totalPages = pageCountFromOffset(m[2]!, perPage);
    break;
  }
  for (const span of doc.querySelectorAll('.pagelink-menu')) {
    if (inPost(span)) continue;
    const t = span.textContent?.trim().match(/^(\d+)\s*страниц/i);
    if (t) {
      totalPages = boundedPageCount(Number(t[1]));
      break;
    }
  }
  if (totalPages <= 1) {
    for (const last of doc.querySelectorAll<HTMLAnchorElement>('.pagelinklast a[href*="st="]')) {
      if (inPost(last)) continue;
      const s = last.getAttribute('href')?.match(/[?&]st=(\d+)(?:&|$)/);
      if (s) totalPages = pageCountFromOffset(s[1]!, perPage);
      break;
    }
  }
  return { perPage, totalPages };
}

/** Разбор одной страницы темы. Цитаты / код / спойлеры — в зависимости от настроек. */
export function parsePosts(doc: Document, o: { quotes: boolean; code: boolean; links: boolean; images: ImageMode; format: string; collectResource?: import('../core/types').ResourceCollector; attachments?: boolean }, seen: Set<string>): Item[] {
  const out: Item[] = [];
  const mode = o.format === 'md' ? 'md' : 'text';
  postRoots(doc).forEach(tab => {
    const id = tab.getAttribute('data-post') ?? '';
    if (id && seen.has(id)) return; // страницы «съезжают», когда в теме появляются новые сообщения
    const body = postBody(tab);
    if (!body) return;

    // номер — только цифры: в тексте ссылки он бывает как «#12», так и «Сообщение #12»
    const dateEl=dateField(tab);
    const numberLink=tab.querySelector('a[title="'+LINK_TITLE+'"]')??(mobilePost(tab)?Array.from(dateEl?.querySelectorAll('a')??[]).find(a=>/^\s*#\d+\s*$/.test(a.textContent??'')):null);
    const num=(numberLink?.textContent??'').replace(/\D/g,'')||id||'?';
    const author=tab.querySelector(mobilePost(tab)?'.post_header .post_nick a[data-av], .post_header .post_nick a[href*="showuser"]':'.normalname a')?.textContent?.trim()
      ||tab.querySelector(mobilePost(tab)?'.post_header .post_nick':'.normalname')?.textContent?.trim()||'Гость';
    const dateCell=(dateEl?.textContent??'').replace(/\s+/g,' ');
    const date = dateCell.match(/(?:Сегодня|Вчера|\d{2}\.\d{2}\.\d{2,4}),?\s*\d{1,2}:\d{2}/)?.[0] ?? '';

    const temp = body.cloneNode(true) as Element;
    temp.querySelectorAll('script, style, .attach, .signature, .edit, .post-edit-reason, video, iframe').forEach(e => e.remove());
    temp.querySelectorAll('.post-block.quote, .quote').forEach(q => {
      // Без цитат остаётся только имя цитируемого: «Цитата(Петя @ 05.10.26, 14:05)» → «Петя».
      const title = (q.querySelector('.block-title')?.textContent ?? '').trim();
      const who = title.match(/\(([^@)]+?)\s*@/)?.[1] ?? title.replace(/^Цитата:?\s*/i, '');
      const bq = doc.createElement('blockquote');
      bq.textContent = o.quotes ? (title ? title + ':\n' : '') + (q.querySelector('.block-body')?.textContent ?? q.textContent ?? '').trim() : who;
      q.replaceWith(bq);
    });
    temp.querySelectorAll('.post-block.code').forEach(c => {
      if (!o.code) return c.remove();
      const pre = doc.createElement('pre');
      pre.textContent = c.querySelector('.block-body')?.textContent ?? c.textContent ?? '';
      c.replaceWith(pre);
    });
    temp.querySelectorAll('.post-block.spoil').forEach(s => {
      const title = s.querySelector('.block-title')?.textContent?.trim() || 'spoiler';
      const p = doc.createElement('div');
      p.textContent = `▸ ${title}:\n${s.querySelector('.block-body')?.textContent?.trim() ?? ''}`;
      s.replaceWith(p);
    });

    const text = domToText(temp, { mode, links: o.links, images: o.images, collectResource: o.collectResource, attachments: o.attachments });
    if (!text) return;
    if (id) seen.add(id);
    out.push({ id: String(num).replace(/^#/, ''), author, date, score: null, level: 0, replyTo: null, text });
  });
  return out;
}

/** Retain only post tables; keep rich content independent of the selected output format. */
export function snapshotPosts(doc: Document, now = new Date()): { html: string; ids: string[] } {
  const posts=postRoots(doc);
  const ids = posts.map(t=>t.getAttribute('data-post')!);
  const container=doc.createElement('div');
  for(const post of posts){
    const clone=post.cloneNode(true) as Element;
    clone.querySelectorAll('script,style,iframe,object,embed,form,input,button,textarea,select,template,.signature').forEach(e=>e.remove());
    for(const node of [clone,...Array.from(clone.querySelectorAll('*'))]){
      for(const attr of Array.from(node.attributes))if(/^on/i.test(attr.name)||attr.name==='srcdoc'||attr.name==='nonce')node.removeAttribute(attr.name);
    }
    const date=dateField(clone);
    if(date){
      const text=date.textContent??'', match=text.match(/(Сегодня|Вчера),?\s*(\d{1,2}:\d{2})/);
      if(match){
        // Relative dates must not change meaning on the next export.
        const day=new Date(now);
        if(match[1]==='Вчера')day.setDate(day.getDate()-1);
        const pad=(n:number)=>String(n).padStart(2,'0');
        const replacement=pad(day.getDate())+'.'+pad(day.getMonth()+1)+'.'+day.getFullYear()+', '+match[2];
        // Preserve the mobile permalink/visible message number beside the date.
        const node=Array.from(date.childNodes).find(n=>n.nodeType===3&&n.textContent?.includes(match[0]));
        if(node)node.textContent=node.textContent!.replace(match[0],replacement);
        else if(!mobilePost(clone))date.textContent=text.replace(match[0],replacement);
      }
    }
    container.append(clone);
  }
  return {html:container.innerHTML,ids};
}
export const fourpda: SiteAdapter = {
  id: '4pda',
  name: '4PDA',
  kind: 'topic',
  paged: true,
  hasComments: false,
  detect: ({ url }) => /(^|\.)4pda\.(to|ru)$/.test(url.hostname) && url.searchParams.has('showtopic'),

  async extract({ url, doc, fetch: f, cache, pageCache, signal }, o, progress): Promise<ParsedDoc> {
    const L = tFor(o.lang);
    const topicId = url.searchParams.get('showtopic')!;
    const base = `${url.origin}/forum/index.php?showtopic=${topicId}`;
    const title = (doc.querySelector('h1[itemprop="name"], .topic_title_post')?.textContent || doc.title || '').trim();
    let pagination:ReturnType<typeof detectPagination>;
    try{pagination=detectPagination(doc,url);}catch(e){if(e instanceof ExportReadError&&e.code==='PAGINATION')throw new ExportReadError('PAGINATION',o.lang==='ru'?'4PDA: не удалось определить число сообщений на мобильной странице.':'4PDA: could not determine mobile page size.',e.detail);throw e;}
    const {perPage,totalPages}=pagination;
    const here=mobileCurrentPage(doc,url,perPage,totalPages);

    const count = o.percent >= 100 ? totalPages : Math.max(1, Math.ceil((totalPages * o.percent) / 100));
    if (count > MAX_4PDA_EXPORT_PAGES) {
      throw new Error(`4PDA export exceeds ${MAX_4PDA_EXPORT_PAGES} pages per operation; select a smaller percentage`);
    }
    const start = totalPages - count;
    const pages = Array.from({ length: count }, (_, i) => start + i);
    const scope = o.forumCache && pageCache ? forumScope(url,perPage) : null;
    const prefix = scope ? '4pda:durable:'+scope+':' : `4pda:${url.origin}:${topicId}:${perPage}:`;
    const temporary = temporaryPages(cache,prefix);
    const ru = o.lang==='ru';
    const check = () => signal?.throwIfAborted();
    const key = (p: number) => prefix+p;
    // «Пропустить»: страницы, на которых сайт ограничил запросы, исключаются из этого и следующих запусков
    const skipKey = prefix+'skip';
    const hitKey = prefix+'hit';
    const skipped = new Set<number>(cache.get<number[]>(skipKey) ?? []);
    if (o.skip) for (const p of cache.get<number[]>(hitKey) ?? []) skipped.add(p);
    cache.set(skipKey, [...skipped]);
    const hit = new Set<number>();
    cache.set(hitKey, []);

    const persisted = new Map<number,PageMeta>();
    let storageProblem = false, writeEnabled=!!scope, rebuilt = false, downloaded = 0;
    const selected = new Set(pages.filter(p=>!skipped.has(p)));
    const total = () => selected.size;
    const available = new Set<number>();
    const errors = new Map<number,string>();
    const failureCodes = new Map<number,ExportFailureCode>();
    const statuses = new Map<number,number>();
    const done = () => available.size;
    const report = (stage: 'cache'|'download'|'parse', current: string, page?: number, pageError?: ExportFailureCode,httpStatus?:number) =>
      progress({done:done(),total:total(),stage,current,page,failed:errors.size,pageError,httpStatus});
    report('cache',ru?'Проверка кэша':'Checking cache');
    if(scope && pageCache){
      try{
        for(const row of await boundedCache(pageCache.list(scope)))if(!skipped.has(row.page))persisted.set(row.page,row);
        if(!o.partial && [...persisted.keys()].some(p=>p>=totalPages)){
          await boundedCache(pageCache.clear(scope));persisted.clear();cache.deletePrefix(prefix);temporary.clear();rebuilt=true;
        }
      }catch{storageProblem=true;writeEnabled=false;persisted.clear();report('cache',ru?'Кэш недоступен':'Cache unavailable',undefined,'CACHE_UNAVAILABLE');}
    }
    check();
    // Never scan the LRU for every progress update; that also mutates its recency.
    for(const p of selected){
      if(persisted.has(p)||temporary.pages.has(p)) available.add(p);
      else {
        const html=cache.get<string>(key(p));
        if(html){temporary.set(p,html,ru);available.add(p);}
      }
    }
    const has = (p:number) => available.has(p);
    const missing = () => pages.filter(p=>selected.has(p)&&!has(p));
    const workers = Math.min(o.concurrency, SAFE_CONCURRENCY);
    const delay = Math.max(o.delayMs, SAFE_DELAY_MS);
    const fetched = new Set<number>();
    let consecutiveNetworkErrors = 0;
    async function readPage(page:number):Promise<PageSnapshot>{
      check();
      const target=base+'&st='+page*perPage;
      let postDoc:Document,html:string;
      if(here===page){
        // Use the actually loaded mobile document once; no redundant GET of
        // this page, no desktop UA spoof, no bypass of a server restriction.
        postDoc=doc;html='';
      }else{
        const request=new AbortController();
        const abort=()=>request.abort(signal?.reason);
        signal?.addEventListener('abort',abort,{once:true});
        if(signal?.aborted)abort();
        let timedOut=false;
        const timer=setTimeout(()=>{timedOut=true;request.abort(new Error('4PDA page request timed out'));},PAGE_TIMEOUT);
        try{
          const response=await fetchRetry(f,target,{signal:request.signal}, {blockStatuses:[403]});
          if(response.url){
            const actual=new URL(response.url);
            if(actual.origin!==url.origin||actual.searchParams.get('showtopic')!==topicId||Number(actual.searchParams.get('st')??0)!==page*perPage)
              throw new ExportReadError('WRONG_PAGE',ru?'Ответ перенаправлен на другую страницу':'Response redirected to another page');
          }
          const bytes=await response.arrayBuffer();
          try{
            html=decodeForumHtml(bytes,response.headers.get('content-type'));
            postDoc=new DOMParser().parseFromString(html,'text/html');
          }catch{
            throw new ExportReadError('FAILED',ru?'Не удалось разобрать HTML страницы':'Could not decode or parse page HTML');
          }
        }catch(e){if(timedOut)throw new ExportReadError('TIMEOUT',ru?'Тайм-аут загрузки страницы':'Page download timed out');throw e;}
        finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
        check();
      }
      const snapshot=snapshotPosts(postDoc);
      if(!snapshot.ids.length){
        const code=emptyForumPage(postDoc);
        throw new ExportReadError(code,code==='VERIFICATION'?(o.lang==='ru'?'Страница проверки доступа':'Access verification page'):code==='SITE_ERROR'?(o.lang==='ru'?'Страница ошибки форума':'Forum error page'):(o.lang==='ru'?'Не найдены блоки сообщений (HTML получен)':'No recognized post blocks (HTML received)'));
      }
      if(here!==page)downloaded++;
      fetched.add(page);
      // Snapshot validation happens before progress is counted.
      return {...snapshot,scope:scope??'',page,title:title.slice(0,500),fetchedAt:Date.now(),bytes:new TextEncoder().encode(snapshot.html).byteLength};
    }
    async function saveSnapshot(snapshot:PageSnapshot){
      check();
      let saved=false;
      if(scope&&pageCache&&writeEnabled){
        try{
          saved=await boundedCache(pageCache.write(snapshot));
          if(saved){const {html:_,...meta}=snapshot;persisted.set(snapshot.page,meta);}
        }catch{/* fall back to bounded temporary storage */}
        if(!saved){storageProblem=true;writeEnabled=false;report('cache',ru?'Постоянный кэш недоступен; временный буфер':'Persistent cache unavailable; using temporary buffer',snapshot.page+1,'CACHE_UNAVAILABLE');}
      }
      check();
      if(!saved) temporary.set(snapshot.page,snapshot.html,ru);
      cache.set(key(snapshot.page),snapshot.html);
      available.add(snapshot.page);
    }
    function onPageError(page:number,e:unknown){
      check();
      if(e instanceof PageBufferLimitError)throw e;
      if(e instanceof RateLimitError){hit.add(page);cache.set(hitKey,[...hit]);report('download',(ru?'Ограничение HTTP ':'HTTP restriction ')+e.status,page+1,'HTTP_ERROR',e.status);throw e;}
      const code=e instanceof ExportReadError?e.code:e instanceof HttpError?'HTTP_ERROR':'REQUEST_FAILED';
      failureCodes.set(page,code);
      if(e instanceof HttpError)statuses.set(page,e.status);
      errors.set(page,e instanceof ExportReadError||e instanceof HttpError?e.message:(ru?'Ошибка или тайм-аут сетевого запроса':'Network request failed or timed out'));
    }
    const fetchPage=async(page:number)=>{
      check();
      report('download',(ru?'Загрузка стр. ':'Loading page ')+(page+1),page+1);
      try{
        await saveSnapshot(await readPage(page));
        errors.delete(page);failureCodes.delete(page);statuses.delete(page);
        consecutiveNetworkErrors = 0;
      }catch(e){onPageError(page,e);}
      const code=failureCodes.get(page);
      report('download',(code?(ru?'Ошибка стр. ':'Failed page '):(ru?'Загружена стр. ':'Loaded page '))+(page+1)+(code?' · '+code:''),page+1,code,statuses.get(page));
      if (code === 'REQUEST_FAILED' || code === 'TIMEOUT') {
        consecutiveNetworkErrors++;
        if (consecutiveNetworkErrors >= 3) throw new PausedError(ru ? '4PDA: несколько сетевых ошибок подряд. Проверьте соединение и нажмите «Продолжить».' : '4PDA: repeated network errors. Check the connection and select Continue.', done(), total());
      } else consecutiveNetworkErrors = 0;
    };
    if(!o.partial){
      try{
        // Refresh the newest cached page: it may have grown since the last export.
        // On resume, an already refreshed page in the short-lived cache is reused.
        const anchor=scope ? [...persisted.keys()].filter(p=>pages.includes(p)&&!skipped.has(p)).sort((a,b)=>b-a)[0] : undefined;
        if(anchor!==undefined && !cache.has(key(anchor))&&!temporary.pages.has(anchor)){
          const old=persisted.get(anchor)!;
          persisted.delete(anchor);available.delete(anchor);
          report('cache',(ru?'Проверка актуальности стр. ':'Checking cached page ')+(anchor+1),anchor+1);
          try{
            const fresh=await readPage(anchor);
            // A different prefix means page offsets have shifted (e.g. deleted posts).
            if(old.ids.some((id,i)=>fresh.ids[i]!==id)){
              try{await boundedCache(pageCache!.clear(scope!));}catch{storageProblem=true;writeEnabled=false;}
              persisted.clear();cache.deletePrefix(prefix);temporary.clear();available.clear();rebuilt=true;
            }
            await saveSnapshot(fresh);
          }catch(e){onPageError(anchor,e);}
          // If validation failed, do not silently export a stale or misaligned snapshot.
          if(!has(anchor)){
            if(errors.has(anchor))throw new Error((o.lang==='ru'?'Не удалось проверить актуальность кэша: ':'Could not validate cached pages: ')+errors.get(anchor));
          }
        }
        report('download',ru?'Загрузка страниц':'Downloading pages');
        await runPool(missing(),workers,fetchPage,delay,e=>e instanceof RateLimitError||e instanceof PausedError||e instanceof PageBufferLimitError||!!signal?.aborted);
      }catch(e){
        check();
        if(e instanceof PausedError)throw e;
        if(!(e instanceof RateLimitError))throw e;
        if(e.status===403&&done()===0)throw new ExportReadError('HTTP_ERROR',L('e_denied',{site:'4PDA',status:403}),{httpStatus:403});
        throw new PausedError(L('w_paused',{site:'4PDA',status:e.status,done:done(),total:total()}),done(),total(),null,true);
      }
    }
    const seen = new Set<string>();
    const items:Item[]=[];
    let reused=0,readEnabled=true;
    report('parse',ru?'Сборка файла':'Assembling file');
    for(const p of pages){
      check();
      if(!selected.has(p))continue;
      let html=temporary.pages.get(p)??cache.get<string>(key(p));
      if(!html&&scope&&persisted.has(p)&&readEnabled){
        try{
          const saved=await boundedCache(pageCache!.read(scope,p));
          if(saved)html=saved.html;
          else {persisted.delete(p);available.delete(p);errors.set(p,'cache entry missing');}
        }catch{persisted.delete(p);available.delete(p);errors.set(p,'cache unavailable');storageProblem=true;readEnabled=false;report('cache',ru?'Ошибка чтения кэша':'Cache read failed',p+1,'CACHE_UNAVAILABLE');}
      }
      if(html){
        if(scope&&!fetched.has(p))reused++;
        items.push(...parsePosts(new DOMParser().parseFromString(html,'text/html'),o,seen));
      }else if(has(p)){
        available.delete(p);errors.set(p,ru?'Страница исчезла из кэша':'Page disappeared from cache');
      }
      if(p%20===0||p===pages[pages.length-1])report('parse',(ru?'Сборка: стр. ':'Assembling: page ')+(p+1),p+1);
    }
    check();
    if(!items.length){
      const first=pages.find(p=>errors.has(p));
      const reason=first===undefined?(o.lang==='ru'?'нет сохранённых сообщений':'no saved posts'):((o.lang==='ru'?'стр. ':'page ')+(first+1)+': '+errors.get(first));
      throw new ExportReadError(first===undefined?'NO_POSTS':failureCodes.get(first)??'NO_POSTS',
        (o.lang==='ru'?'4PDA: не удалось прочитать сообщения. ':'4PDA: no messages captured. ')+reason,
        {layout:mobilePage(doc)?'mobile':postRoots(doc).length?'desktop':'unknown',discovered:postRoots(doc).length,httpStatus:first===undefined?undefined:statuses.get(first)});
    }
    const warnings: string[] = [];
    const failed = pages.filter(p => errors.has(p) && !has(p));
    if (failed.length) warnings.push(`${L('w_pages_failed', { n: failed.length })} (${failed.slice(0, 5).map(p => `стр. ${p + 1}: ${errors.get(p)}`).join('; ')})`);
    if (skipped.size) warnings.push(L('w_skipped_pages', { n: skipped.size, list: [...skipped].map(p => p + 1).join(', ') }));
    if (o.partial && done() < total()) warnings.push(L('w_partial', { done: done(), total: total() }));
    if (scope && storageProblem) warnings.push(o.lang==='ru'?'Часть страниц не удалось сохранить/прочитать в постоянном кэше (лимит или ошибка хранилища).':'Some pages could not be cached (storage limit or error).');
    if (scope && rebuilt) warnings.push(o.lang==='ru'?'Структура темы изменилась: кэш перестроен.':'Topic pagination changed: cache rebuilt.');
    if (!o.partial) {cache.deletePrefix(prefix);buffers.delete(cache);} // после «сохранить, что есть» скачанное остаётся для докачки
    return {
      ...(scope && {cacheStats:{reused,downloaded}}),
      id: topicId,
      site: '4pda.to',
      kind: 'topic',
      title,
      url: base,
      meta: [
        ...(o.percent >= 100 ? [] : ([[L('m_range'), L('range_pages', { n: o.percent, from: start + 1, to: totalPages })]] as Meta[])),
      ],
      body: '',
      items,
      totalItems: null,
      warnings,
    };
  },
};
