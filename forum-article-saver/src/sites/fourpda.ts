import { forumScope, type PageMeta, type PageSnapshot } from '../core/page-cache';
import type { ImageMode, Item, Meta, ParsedDoc, SiteAdapter } from '../core/types';
import { fetchRetry, PausedError, RateLimitError, runPool } from '../core/http';
import { domToText } from '../core/html';
import { t, tFor } from '../core/i18n';

const LINK_TITLE = 'Ссылка на это сообщение';
/** Предел параллелизма и пауза между запросами: выше этого 4PDA отвечает 429. */
const SAFE_CONCURRENCY = 3;
const SAFE_DELAY_MS = 400;
const DEFAULT_PER_PAGE = 20;
const MAX_PER_PAGE = 200;
// Metadata may describe enormous, valid topics; the actual extraction remains bounded.
export const MAX_4PDA_PAGES = 1_000_000;
export const MAX_4PDA_EXPORT_PAGES = 10_000;

const inPost = (node: Element): boolean => !!node.closest('table.ipbtable[data-post]');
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

export function detectPagination(doc: Document): { perPage: number; totalPages: number } {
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
  doc.querySelectorAll('table.ipbtable[data-post]').forEach(tab => {
    const id = tab.getAttribute('data-post') ?? '';
    if (id && seen.has(id)) return; // страницы «съезжают», когда в теме появляются новые сообщения
    const body = tab.querySelector('.postcolor');
    if (!body) return;

    // номер — только цифры: в тексте ссылки он бывает как «#12», так и «Сообщение #12»
    const num = (tab.querySelector(`a[title="${LINK_TITLE}"]`)?.textContent ?? '').replace(/\D/g, '') || id || '?';
    const author = tab.querySelector('.normalname a')?.textContent?.trim() || tab.querySelector('.normalname')?.textContent?.trim() || 'Гость';
    const dateCell = (tab.querySelector('td.row2[id^="ph-"][id$="-d2"]')?.textContent ?? '').replace(/\s+/g, ' ');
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
  const posts = Array.from(doc.querySelectorAll('table.ipbtable[data-post]')).filter(t=>/^\d+$/.test(t.getAttribute('data-post')??'') && !!t.querySelector('.postcolor'));
  const ids = posts.map(t=>t.getAttribute('data-post')!);
  const container=doc.createElement('div');
  for(const post of posts){
    const clone=post.cloneNode(true) as Element;
    clone.querySelectorAll('script,style,iframe,object,embed,form,input,button,textarea,select,template,.signature').forEach(e=>e.remove());
    for(const node of [clone,...Array.from(clone.querySelectorAll('*'))]){
      for(const attr of Array.from(node.attributes))if(/^on/i.test(attr.name)||attr.name==='srcdoc'||attr.name==='nonce')node.removeAttribute(attr.name);
    }
    const date=clone.querySelector('td.row2[id^="ph-"][id$="-d2"]');
    if(date){
      const text=date.textContent??'', match=text.match(/(Сегодня|Вчера),?\s*(\d{1,2}:\d{2})/);
      if(match){
        // Relative dates must not change meaning on the next export.
        const day=new Date(now);
        if(match[1]==='Вчера')day.setDate(day.getDate()-1);
        const pad=(n:number)=>String(n).padStart(2,'0');
        date.textContent=text.replace(match[0],pad(day.getDate())+'.'+pad(day.getMonth()+1)+'.'+day.getFullYear()+', '+match[2]);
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

  async extract({ url, doc, fetch: f, cache, pageCache }, o, progress): Promise<ParsedDoc> {
    const L = tFor(o.lang);
    const topicId = url.searchParams.get('showtopic')!;
    const base = `${url.origin}/forum/index.php?showtopic=${topicId}`;
    const title = (doc.querySelector('h1[itemprop="name"]')?.textContent || doc.title || '').trim();
    const { perPage, totalPages } = detectPagination(doc);

    const count = o.percent >= 100 ? totalPages : Math.max(1, Math.ceil((totalPages * o.percent) / 100));
    if (count > MAX_4PDA_EXPORT_PAGES) {
      throw new Error(`4PDA export exceeds ${MAX_4PDA_EXPORT_PAGES} pages per operation; select a smaller percentage`);
    }
    const start = totalPages - count;
    const pages = Array.from({ length: count }, (_, i) => start + i);
    const scope = o.forumCache && pageCache ? forumScope(url,perPage) : null;
    const prefix = scope ? '4pda:durable:'+scope+':' : `4pda:${topicId}:`;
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
    let storageProblem = false, rebuilt = false, downloaded = 0;
    if(scope && pageCache){
      try{
        for(const row of await pageCache.list(scope))if(!skipped.has(row.page))persisted.set(row.page,row);
        if(!o.partial && [...persisted.keys()].some(p=>p>=totalPages)){
          await pageCache.clear(scope);persisted.clear();cache.deletePrefix(prefix);rebuilt=true;
        }
      }catch{storageProblem=true;persisted.clear();}
    }
    const has = (p:number) => cache.has(key(p)) || persisted.has(p);
    const missing = () => pages.filter(p => !has(p) && !skipped.has(p));
    const done = () => pages.filter(p => has(p)).length;
    const total = () => count - pages.filter(p => skipped.has(p)).length;
    const errors = new Map<number, string>();
    const workers = Math.min(o.concurrency, SAFE_CONCURRENCY);
    const delay = Math.max(o.delayMs, SAFE_DELAY_MS);
    const fetched = new Set<number>();
    async function readPage(page:number):Promise<PageSnapshot|null>{
      const target=base+'&st='+page*perPage;
      const response=await fetchRetry(f,target,{}, {blockStatuses:[403]});
      if(response.url){
        const actual=new URL(response.url);
        if(actual.origin!==url.origin || actual.searchParams.get('showtopic')!==topicId || Number(actual.searchParams.get('st')??0)!==page*perPage)throw new Error('unexpected topic/page');
      }
      const html=new TextDecoder('windows-1251').decode(await response.arrayBuffer());
      const postDoc=new DOMParser().parseFromString(html,'text/html');
      const snapshot=snapshotPosts(postDoc);
      if(!snapshot.ids.length)throw new Error('нет сообщений');
      downloaded++;fetched.add(page);
      if(!scope){cache.set(key(page),html);return null;}
      return {...snapshot,scope,page,title:title.slice(0,500),fetchedAt:Date.now(),bytes:new TextEncoder().encode(snapshot.html).byteLength};
    }
    async function saveSnapshot(snapshot:PageSnapshot){
      cache.set(key(snapshot.page),snapshot.html);
      if(!pageCache)return;
      try{
        if(await pageCache.write(snapshot)){const {html:_,...meta}=snapshot;persisted.set(snapshot.page,meta);}
        else storageProblem=true;
      }catch{storageProblem=true;}
    }
    function onPageError(page:number,e:unknown){
      if(e instanceof RateLimitError && e.status===403 && done()===0)throw new Error(L('e_denied',{site:'4PDA',status:403}));
      if(e instanceof RateLimitError){hit.add(page);cache.set(hitKey,[...hit]);throw e;}
      errors.set(page,(e as Error).message);
    }
    const fetchPage=async(page:number)=>{
      try{
        const snapshot=await readPage(page);
        if(snapshot)await saveSnapshot(snapshot);
        errors.delete(page);
      }catch(e){onPageError(page,e);}
      progress({done:done(),total:total()});
    };
    if(!o.partial){
      try{
        // Refresh the newest cached page: it may have grown since the last export.
        // On resume, an already refreshed page in the short-lived cache is reused.
        const anchor=scope ? [...persisted.keys()].filter(p=>pages.includes(p)&&!skipped.has(p)).sort((a,b)=>b-a)[0] : undefined;
        if(anchor!==undefined && !cache.has(key(anchor))){
          const old=persisted.get(anchor)!;
          persisted.delete(anchor);
          try{
            const fresh=await readPage(anchor);
            if(fresh){
              // A different prefix means page offsets have shifted (e.g. deleted posts).
              if(old.ids.some((id,i)=>fresh.ids[i]!==id)){
                try{await pageCache!.clear(scope!);}catch{storageProblem=true;}
                persisted.clear();cache.deletePrefix(prefix);rebuilt=true;
              }
              await saveSnapshot(fresh);
            }
          }catch(e){
            if(e instanceof RateLimitError && e.status===403)throw new Error(L('e_denied',{site:'4PDA',status:403}));
            onPageError(anchor,e);
          }
          // If validation failed, do not silently export a stale or misaligned snapshot.
          if(!has(anchor)){
            if(errors.has(anchor))throw new Error((o.lang==='ru'?'Не удалось проверить актуальность кэша: ':'Could not validate cached pages: ')+errors.get(anchor));
          }
        }
        progress({done:done(),total:total()});
        await runPool(missing(),workers,fetchPage,delay,e=>e instanceof RateLimitError);
      }catch(e){
        if(!(e instanceof RateLimitError))throw e;
        throw new PausedError(L('w_paused',{site:'4PDA',status:e.status,done:done(),total:total()}),done(),total(),null,true);
      }
    }
    const seen = new Set<string>();
    const items:Item[]=[];
    let reused=0;
    for(const p of pages){
      let html=cache.get<string>(key(p));
      if(!html&&scope&&persisted.has(p)){
        try{
          const saved=await pageCache!.read(scope,p);
          if(saved)html=saved.html;
          else {persisted.delete(p);errors.set(p,'cache entry missing');}
        }catch{persisted.delete(p);errors.set(p,'cache unavailable');storageProblem=true;}
      }
      if(html){
        if(scope&&!fetched.has(p))reused++;
        items.push(...parsePosts(new DOMParser().parseFromString(html,'text/html'),o,seen));
      }
    }
    if (!items.length) throw new Error(L('e_nothing'));
    const warnings: string[] = [];
    const failed = pages.filter(p => errors.has(p) && !has(p));
    if (failed.length) warnings.push(`${L('w_pages_failed', { n: failed.length })} (${failed.slice(0, 5).map(p => `стр. ${p + 1}: ${errors.get(p)}`).join('; ')})`);
    if (skipped.size) warnings.push(L('w_skipped_pages', { n: skipped.size, list: [...skipped].map(p => p + 1).join(', ') }));
    if (o.partial && done() < total()) warnings.push(L('w_partial', { done: done(), total: total() }));
    if (scope && storageProblem) warnings.push(o.lang==='ru'?'Часть страниц не удалось сохранить/прочитать в постоянном кэше (лимит или ошибка хранилища).':'Some pages could not be cached (storage limit or error).');
    if (scope && rebuilt) warnings.push(o.lang==='ru'?'Структура темы изменилась: кэш перестроен.':'Topic pagination changed: cache rebuilt.');
    if (!o.partial) cache.deletePrefix(prefix); // после «сохранить, что есть» скачанное остаётся для докачки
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
