import { detectStore, storeFormat } from '../../sites/stores';
import { isBrowserStore } from '../../sites/browser-stores';
import { getManifestVersionName } from '../../core/build-metadata';
import { StorePanel } from '../../ui/StorePanel';
import { detectMarketplace, marketplaces, type MarketId } from '../../core/marketplaces';
import {marketplacePageKind,type MarketplacePageKind} from '../../core/marketplace-page-kind';
import {AppHeader} from '../../ui/AppHeader';
import { androidRuntime } from '../../core/platform-runtime';
import { openPreparedFiles } from '../../core/export-delivery';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import { ActiveWorkPanel } from './ActiveWorkPanel';
import { selectWorkOverview } from '../../ui/work-overview';
import { cacheStatsLabel, summarizePages, type PageMeta } from '../../core/page-cache';
import { cacheRequest } from '../../core/page-cache-client';
import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { detect, readPageContext, runOnTab, saveAllTabs } from '../../core/pipeline';
import { ghToken } from '../../core/settings';
import { buildFilename } from '../../core/filename';
import { EXT, FORMAT_LABEL } from '../../core/format';
import { count, type Key } from '../../core/i18n';
import type { Action, DetectResult, Msg, RunResult, TabPhase, WorkOverview } from '../../core/messages';
import { authorizeRuntimeMessage, parseRuntimeMessage } from '../../core/runtime-rpc';
import type { DocKind, ExtractOptions, Format, Progress } from '../../core/types';
import { IconCheckCircle, IconCopy, IconDownload, IconHistory, IconTasks } from '../../ui/icons';
import { Radios } from '../../ui/Radios';
import { useSettings } from '../../ui/hooks';
import { resolveActiveWebTabId, uniqueWebTabId, webTabId, type TabCandidate } from '../../core/tab-target';
import { isFirefoxAndroid } from '../../core/platform';
import { copyTextToClipboard } from '../../core/clipboard';
import { analysisKind, analysisFormat } from '../../core/analysis-prompt';
import { AnalysisPromptButton } from '../../ui/AnalysisPromptButton';
import { ProviderFavicon } from '../../ui/ProviderFavicon';

type Status = { kind: 'idle' | 'run' | 'ok' | 'err' | 'paused' | 'ready'; text: string };

const SITES: [string, Key][] = [
  ['Хабр', 'p_site_habr'],
  ['Reddit', 'p_site_reddit'],
  ['4PDA', 'p_site_4pda'],
  ['Discourse', 'p_site_discourse'],
  ['GitHub', 'p_site_github'],
];
const KIND: Record<DocKind, Key> = { article: 'p_kind_article', post: 'p_kind_post', topic: 'p_kind_topic', repo: 'p_kind_repo', list: 'p_kind_list', conversation: 'p_kind_conversation' };
const LIST_MODES = new Set(['issues', 'pulls', 'discussions']);
const POPUP_FORMATS: readonly (readonly [Format, string])[] = [
  ['md', 'MD'], ['txt', 'TXT'], ['json', 'JSON'], ['toon', 'TOON'],
];

async function currentTabId(mobile=false): Promise<number | undefined> {
  const q = new URLSearchParams(location.search).get('tabId'); // для автотестов
  if (q !== null) {
    const id = Number(q);
    return Number.isSafeInteger(id) && id >= 0 ? id : undefined;
  }
  return resolveActiveWebTabId(
    filter=>browser.tabs.query(filter),
    async()=>await browser.runtime.sendMessage({type:'fas/recent-web-tab'} satisfies Msg) as TabCandidate|undefined,
    mobile?async id=>{try{const info=await readPageContext(id);return /^https?:\/\//i.test(info.origin);}catch{return false;}}:undefined,
  );
}

export function App() {
  const { s, lang, patch, tr } = useSettings();
  const ask=useConfirmDialog();
  const [mobile,setMobile]=useState(isFirefoxAndroid(navigator.userAgent));
  const [online,setOnline]=useState(navigator.onLine);
  const [offlineRetry,setOfflineRetry]=useState<{action:Action;options:Partial<ExtractOptions>}|null>(null);
  useEffect(()=>{const on=()=>setOnline(true),off=()=>setOnline(false);window.addEventListener('online',on);window.addEventListener('offline',off);return()=>{window.removeEventListener('online',on);window.removeEventListener('offline',off);};},[]);
  useEffect(()=>{void androidRuntime().then(setMobile);},[]);
  const [tabId, setTabId] = useState<number | null | undefined>(undefined);
  const [store, setStore] = useState<ReturnType<typeof detectStore>>(null);
  const [market,setMarket]=useState<MarketId|null>(null);
  const [marketKind,setMarketKind]=useState<MarketplacePageKind|null>(null);
  const [navCounts,setNavCounts]=useState<{collections:number;tasks:number}>({collections:0,tasks:0});
  const [revision,setRevision]=useState(0);
  const [pane,setPane]=useState('export');
  const [promptPreview,setPromptPreview]=useState<(()=>void)|null>(null);
  const [panel,setPanel]=useState<typeof import('./MarketPanel') | null>(null);
  const [panelError,setPanelError]=useState(false);
  useEffect(()=>{
    setPane('export');
    if (!market || panel) return;
    let active=true;
    setPanelError(false);
    import('./MarketPanel').then(mod=>{ if(active)setPanel(mod); },()=>{ if(active)setPanelError(true); });
    return ()=>{ active=false; };
  },[market,revision]);
  useEffect(()=>{
    if(!market){setNavCounts({collections:0,tasks:0});return;}
    let alive=true;
    const refresh=()=>{
      void browser.runtime.sendMessage({type:'fas/work'} satisfies Msg).then(raw=>{
        if(!alive)return;
        const work=raw as WorkOverview|undefined;
        if(!work||!Array.isArray(work.marketplace)||!Array.isArray(work.tabs)||!work.sessions)return;
        const collections=Object.values(work.fastCollections??{}).filter(c=>c&&c.count>0).length+
          Object.values(work.fullCollections??{}).filter(c=>c&&c.products+c.sellers>0).length;
        const model=selectWorkOverview(work,'tasks',market);
        setNavCounts({collections,tasks:model.running+model.paused});
      }).catch(()=>{});
    };
    const changed=(changes:Record<string,unknown>)=>{
      if(Object.keys(changes).some(key=>/session|phase|record|work|listing|ozonStateV4/i.test(key)))refresh();
    };
    browser.storage.onChanged.addListener(changed);
    refresh();
    return()=>{alive=false;browser.storage.onChanged.removeListener(changed);};
  },[market,pane]);
  const MarketPanel=panel?.MarketPanel;
  const [targetOrigin, setTargetOrigin] = useState<string | null>(null);
  const [tabsList, setTabsList] = useState<{ id:number; title:string; url:string }[]>([]);
  const [site, setSite] = useState<DetectResult | null | undefined>(undefined);
  const [mode, setMode] = useState<string | undefined>();
  const [hasToken, setHasToken] = useState(true);
  const [status, setStatus] = useState<Status>({ kind: 'idle', text: '' });
  const [paused, setPaused] = useState<{ action: Action; done: number; skippable: boolean } | null>(null);
  const [mobileReady, setMobileReady] = useState(false);
  const [inboxReady,setInboxReady]=useState(false);

  const [copyRetry, setCopyRetry] = useState<string | null>(null);
  const [prog, setProg] = useState<Progress | null>(null);
  const [topicCache,setTopicCache]=useState<{pages:number;scopes:string[]}|null>(null);
  const [cacheNote,setCacheNote]=useState('');
  const [stopping,setStopping]=useState(false);
  const exportId=useRef<string|undefined>(undefined);
  const own = useRef(false); // этот popup сам ждёт ответа runOnTab

  // Вкладку ищем сразу, параллельно с загрузкой настроек; определение страницы ждёт только флаг generic.
  useEffect(() => {
    void Promise.all([
      (revision>0&&typeof tabId==='number'?Promise.resolve(tabId):currentTabId(mobile)).catch(()=>undefined),
      mobile ? browser.tabs.query({}).catch(() => []) : Promise.resolve([]),
    ]).then(([id, tabs]) => {
      const known = tabs.flatMap(tab => {
        const verified = webTabId(tab);
        return verified == null ? [] : [{ id: verified, title: tab.title || new URL(tab.url!).hostname, url: tab.url! }];
      }).sort((a,b) => a.title.localeCompare(b.title));
      setTabsList(known);
      setTabId(id ?? (mobile ? uniqueWebTabId(known) : undefined) ?? null);
    });
    void ghToken.get().then(t => setHasToken(!!t));
  }, [mobile,revision]);

  // Прогресс приходит от всех вкладок сразу: показываем только текущую (иначе при параллельных сохранениях цифры мелькают).
  useEffect(() => {
    if (typeof tabId !== 'number') return;
    exportId.current=undefined;
    const onMsg = (raw: unknown, sender: { tab?: { id?: number };frameId?:number }) => {
      const m = parseRuntimeMessage('background', raw);
      if(!m||!authorizeRuntimeMessage('background',m,sender,browser.runtime.getURL('/'),browser.runtime.id))return;
      if(sender.tab?.id!==tabId||sender.frameId!==0)return;
      if(m.type==='fas/phase'&&m.phase.kind==='run')exportId.current=m.phase.runId;
      if (m.type === 'fas/progress' && exportId.current===m.runId) setProg(m.progress);
    };
    browser.runtime.onMessage.addListener(onMsg as never);
    return () => browser.runtime.onMessage.removeListener(onMsg as never);
  }, [tabId]);

  // Popup закрыли и открыли снова (или сохранение запущено горячей клавишей/из другой вкладки): восстанавливаем пауза/ход выполнения.
  useEffect(() => {
    if (typeof tabId !== 'number') return;
    const apply = (ph: TabPhase | null | undefined) => {
      if(!ph)return;
      if(ph.kind==='run')exportId.current=ph.runId;
      if(own.current)return;
      if (ph.kind === 'run') {
        setPaused(null);
        setStatus({ kind: 'run', text: tr('p_saving') });
        setProg({ done: ph.done ?? 0, total: ph.total ?? 0,current:ph.current,failed:ph.failed,stage:ph.stage,page:ph.page });
      }
      else if (ph.kind === 'ready') {
        setMobileReady(true);setInboxReady(!!ph.inboxId);
        setStatus({kind:'ready',text:ph.inboxId?(lang==='ru'?'Файл готов':'File ready'):(lang==='ru'?'Файл готов на исходной странице':'File ready on source page')});
      }
      else if (ph.kind === 'paused') {
        setPaused({ action: ph.action, done: ph.done, skippable: ph.skippable });
        setStatus({ kind: 'paused', text: ph.text });
      } else if (ph.kind === 'failed') {setPaused(null);setProg(null);setMobileReady(false);setInboxReady(false);setStatus({ kind: 'err', text: tr('p_failed', { msg: ph.text }) });}
      else if (ph.kind === 'done') {setPaused(null);setProg(null);setStatus({kind:ph.warning?'ready':'ok',text:ph.warning?(lang==='ru'?'Готово с предупреждениями':'Done with warnings'):tr('p_saved')});}
      else if(ph.kind==='cancelled'){setPaused(null);setProg(null);setStatus({kind:'idle',text:ph.text});}
    };
    browser.runtime.sendMessage({type:'fas/state',tabId} satisfies Msg).then(async r=>{
      const ph=r as TabPhase|null;
      if(ph?.kind==='run'&&mobile){
        // No reinjection or re-execution: query the existing receiver only.
        const live=await browser.tabs.sendMessage(tabId,{type:'fas/run-status'},{frameId:0}).catch(()=>null) as {busy?:boolean}|null;
        if(live?.busy===false){apply({kind:'failed',text:lang==='ru'?'Предыдущая задача прервана. Можно запустить снова.':'Previous task was interrupted. You can run it again.'});return;}
        if(!live){
          const tab=await browser.tabs.get(tabId).catch(()=>null);
          if(!tab||tab.discarded){apply({kind:'failed',text:lang==='ru'?'Браузер выгрузил страницу. Откройте её и повторите.':'The browser discarded the page. Open it and retry.'});return;}
        }
      }
      apply(ph);
    },()=>{});
    const onPhase = (raw: unknown, sender: { tab?: { id?: number };frameId?:number }) => {
      const m = parseRuntimeMessage('background', raw);
      if(!m||!authorizeRuntimeMessage('background',m,sender,browser.runtime.getURL('/'),browser.runtime.id))return;
      if (m.type === 'fas/phase' && sender.tab?.id === tabId && sender.frameId===0 && (m.phase.kind==='run'||exportId.current===m.phase.runId)) apply(m.phase);
    };
    browser.runtime.onMessage.addListener(onPhase as never);
    return () => browser.runtime.onMessage.removeListener(onPhase as never);
  }, [tabId,mobile,revision]);

  const generic = s?.generic;
  useEffect(() => {
    setStore(null);
    if (generic === undefined || tabId === undefined) return;
    if (tabId === null) {setMarket(null);setMarketKind(null);return setSite(null);}
    setMarketKind(null);
    let alive = true;
    void browser.tabs.get(tabId).then(async tab => {
      if(!alive)return;
      const url=tab.url??tab.pendingUrl;
      // Firefox may redact URL metadata; the content script can identify the
      // real document after the existing activeTab/host grant is verified.
      const info=!url?await readPageContext(tabId):null;
      if(!alive)return;
      setTargetOrigin(url&&/^https?:\/\//i.test(url)?new URL(url).origin:info?.origin??null);
      // A redacted tab can still grant activeTab access. Use the actual document
      // only while that permission is valid and discard stale navigation results.
      const source = url ?? (info && !info.marketplace ? await browser.scripting.executeScript({
        target: { tabId }, func: () => location.href,
      }).then(results => results[0]?.result).catch(() => undefined) : undefined);
      if (!alive) return;
      const target = typeof source === 'string' && (!info || source.startsWith(info.origin + '/'))
        ? detectStore(source) : null;
      setStore(target);
      const detected=info?.marketplace ?? detectMarketplace(url);
      setMarket(detected);
      setMarketKind(detected?marketplacePageKind(detected,url):null);
      if (detected || (target && (!generic || isBrowserStore(target.store)))) { setSite(null); return; }
      return detect(tabId, generic).then(
      d => {
        if (!alive) return;
        setSite(d);
        setMode(d?.defaultMode);
      },
      error => {
        if (!alive) return;
        setSite(null);
        if (!target) {
          const detail = (error as Error).message ?? String(error);
          setStatus({ kind: 'err', text: `${tr('p_cantInject')} (${detail})` });
        }
      },
      );
    }).catch(error=>{if(alive){setMarket(null);setSite(null);setStatus({kind:'err',text:tr('p_cantInject')+' · '+String((error as Error).message??error)});}});
    return () => { alive = false; };
  }, [generic, tabId,revision]);

  useEffect(()=>{
    if(site?.id!=='4pda'||typeof tabId!=='number'){setTopicCache(null);return;}
    let alive=true;
    void (async()=>{
      const tab=await browser.tabs.get(tabId);if(!tab.url)return;
      const url=new URL(tab.url),prefix=url.origin+'|'+url.searchParams.get('showtopic')+'|';
      const topics=summarizePages(await cacheRequest<PageMeta[]>({type:'fas/page-cache-list'})).filter(t=>t.scope.startsWith(prefix));
      if(alive)setTopicCache({pages:topics.reduce((n,t)=>n+t.pages,0),scopes:topics.map(t=>t.scope)});
    })().catch(()=>{if(alive)setTopicCache(null);});
    return ()=>{alive=false;};
  },[site,tabId,status.kind]);
  if (!s) return null;
  const running = status.kind === 'run';
  const isDigest = mode === 'digest';
  const needsToken = mode === 'discussions' && !hasToken;

  const finish = async (res: RunResult, action: Action, options: Partial<ExtractOptions>) => {
    if(res.started)return;
    setProg(null);
    const caveat = res.warnings?.[0];
    if(res.paused||res.cancelled){setOfflineRetry(null);}
    if (res.manualDownload && res.ok) {
      setOfflineRetry(null);
      setMobileReady(true);setInboxReady(!!res.inboxId);
      setPaused(null);
      return setStatus({kind:'ready',text:(res.inboxId?(lang==='ru'?'Файл готов':'File ready'):(lang==='ru'?'Файл готов на исходной странице':'File ready on source page'))+(caveat?' · '+caveat:'')});
    }
    if (res.paused) {
      setPaused({ action, done: res.paused.done, skippable: !!res.paused.skippable });
      return setStatus({ kind: 'paused', text: res.error ?? '' });
    }
    setPaused(null);
    if(res.cancelled)return setStatus({kind:'idle',text:res.error??''});
    if (!res.ok) {
      if(!navigator.onLine)setOfflineRetry({action,options});
      else setOfflineRetry(null);
      return setStatus({ kind: 'err', text: tr('p_failed', { msg: res.error ?? '' }) });
    }
    setOfflineRetry(!navigator.onLine?{action,options}:null);
    if (action === 'copy' && res.text != null) {
      try {
        await copyTextToClipboard(res.text);
      } catch (e) {
        if (mobile) {
          setCopyRetry(res.text);
          return setStatus({kind:'ready',text:lang==='ru'
            ? 'Текст готов. Нажмите «Копировать» ещё раз.'
            : 'Text ready. Tap Copy again.'});
        }
        return setStatus({ kind: 'err', text: tr('p_failed', { msg: (e as Error).message }) });
      }
      setStatus(caveat
        ? {kind:'ready',text:tr('p_copied')+' · '+caveat}
        : {kind:'ok',text:tr('p_copied')+(res.cacheStats?' · '+cacheStatsLabel(res.cacheStats,lang==='ru'):'')});
    } else {
      setStatus(caveat ? {kind:'ready',text:tr('p_saved')+' · '+caveat}
        : {kind:'ok',text:`${tr('p_saved')}${res.count ? ` · ${count(lang, res.count, res.unit ?? 'comments')}` : ''}${res.cacheStats?' · '+cacheStatsLabel(res.cacheStats,lang==='ru'):''}`});
    }
  };

  const go = async (action: Action, over: Partial<ExtractOptions> = {}) => {
    if (typeof tabId !== 'number' || own.current || status.kind === 'run') return;
    own.current = true;
    setStatus({ kind: 'run', text: tr('p_saving') });
    setStopping(false);
    setMobileReady(false);setInboxReady(false);
    setOfflineRetry(null);
    setCopyRetry(null);
    setProg({ done: 0, total: 0 });
    setPaused(null);
    try {
      const result=await runOnTab(tabId,action,s,{mode,...over},undefined,mobile);
      if(result.started){
        // Continue the content-side task with the source in the foreground.
        // Completion is independent of the lifetime of this popup.
        await browser.tabs.update(tabId,{active:true}).catch(()=>{});
      }else await finish(result,action,over);
    } catch (e) {
      if(!navigator.onLine)setOfflineRetry({action,options:over});
      setStatus({ kind: 'err', text: tr('p_failed', { msg: (e as Error).message ?? String(e) }) });
    } finally {
      own.current = false;
      setStopping(false);
    }
  };

  const stopExport = async () => {
    if (typeof tabId !== 'number' || !running || stopping) return;
    setStopping(true);
    try {
      let runId = exportId.current;
      if (!runId) {
        const live = await browser.tabs.sendMessage(tabId, { type: 'fas/run-status' }, { frameId: 0 }).catch(() => null) as { runId?: string } | null;
        runId = live?.runId;
      }
      if (!runId) return;
      setStatus({ kind: 'run', text: lang === 'ru' ? 'Останавливаю…' : 'Stopping…' });
      const r = await browser.runtime.sendMessage({ type: 'fas/work-cancel', tabId, runId } satisfies Msg).catch(() => null) as { ok?: boolean } | null;
      if (!r?.ok) {
        await browser.tabs.sendMessage(tabId, { type: 'fas/cancel-run', runId } satisfies Msg, { frameId: 0 }).catch(() => false);
      }
    } finally {
      setStopping(false);
    }
  };

  const allTabs = async () => {
    if (own.current || status.kind === 'run') return;
    own.current = true;
    try {
      const origins = ['<all_urls>'];
      // permissions.request must remain in the original click gesture.
      if (!(await browser.permissions.request({ origins }))) return;
      setStatus({ kind: 'run', text: tr('p_saving') });
      const { ok, total } = await saveAllTabs(s, mobile ? 1 : 2);
      setStatus(total ? mobile
        ? {kind: 'ready',text:lang==='ru' ? `Подготовлено ${ok}/${total} файлов. Проверьте «Готовые файлы» и исходные вкладки.` : `${ok}/${total} files prepared. Check Prepared files and source tabs.`}
        : { kind: ok ? 'ok' : 'err', text: tr('p_allTabsDone', { ok, total }) }
        : { kind: 'err', text: tr('p_allTabsNone') });
    } catch (e) {
      setStatus({ kind: 'err', text: tr('p_failed', { msg: (e as Error).message ?? String(e) }) });
    } finally {
      own.current = false;
      setProg(null);
    }
  };

  const fileHint = site ? buildFilename(s.filenameTemplate, { title: site.title, site: site.label }, EXT[s.format]) : '';
  const pct = prog && prog.total ? Math.round((prog.done / prog.total) * 100) : 0;
  const amountText = s.percent >= 100 ? tr('p_amountAll') : tr('p_amountLast', { n: s.percent });
  const modeKey = (m: string) => `mode_${m}` as Key;
  const setGh = (p: Partial<typeof s.github>) => patch({ github: { ...s.github, ...p } });
  const provider = store
    ? ({play:'googleplay',rustore:'rustore',gallery:'appgallery',chrome:'chromewebstore',firefox:'firefoxaddons',edge:'edgeaddons'} as Record<string,string>)[store.store] ?? store.store
    : market ? market
    : site ? ({'4pda':'fourpda'} as Record<string,string>)[site.id] ?? site.id
    : '';
  const sourceName = store?.name ?? (market ? marketplaces[market].label : site?.label);
  const sourceKind = store
    ? isBrowserStore(store.store)
      ? `${lang === 'ru' ? 'Расширение' : 'Extension'} · ${storeFormat(store.store)}`
      : `${lang === 'ru' ? 'Приложение' : 'Application'} · ${storeFormat(store.store)}`
    : market ? (marketKind==='product'?(lang==='ru'?'Карточка товара':'Product page'):marketKind==='store'?(lang==='ru'?'Профиль продавца':'Seller profile'):marketKind==='listing'?(lang==='ru'?'Выдача товаров':'Product listing'):(lang==='ru'?'Товарный каталог':'Product catalog'))
    : site ? tr(mode && site.modes ? modeKey(mode) : KIND[site.kind]) : '';
  const richIdentity = Boolean((site || store) && !market);

  const articleExportNode = !market && site ? (
    <div class="article-export">
      <section class="controls" aria-label={tr('p_format')}>
        {site.modes && site.modes.length > 1 && mode && (
          <div class="row mode-row">
            <label for="mode">{tr('p_mode')}</label>
            <select id="mode" class="field" value={mode} onChange={e => setMode(e.currentTarget.value)}>
              {site.modes.map(m => (
                <option value={m}>{tr(modeKey(m))}</option>
              ))}
            </select>
          </div>
        )}
        {mode && LIST_MODES.has(mode) && (
          <div class="row mode-row">
            <label for="ghstate">{tr('p_state')}</label>
            <select id="ghstate" class="field" value={s.github.state} onChange={e => setGh({ state: e.currentTarget.value as typeof s.github.state })}>
              {(['all', 'open', 'closed'] as const).map(v => (
                <option value={v}>{tr(`state_${v}` as Key)}</option>
              ))}
            </select>
          </div>
        )}
        {site.hasComments && !isDigest && (
          <div class="row mode-row">
            <label for="cm">{tr('p_mode')}</label>
            <select id="cm" class="field" value={s.comments ? 'include' : 'exclude'} onChange={e => patch({ comments: e.currentTarget.value === 'include' })}>
              <option value="include">{tr(KIND[site.kind])}{lang==='ru'?' с комментариями':' with comments'}</option>
              <option value="exclude">{tr(KIND[site.kind])}{lang==='ru'?' без комментариев':' without comments'}</option>
            </select>
          </div>
        )}
        <div class="row format-row">
          <span class="lbl" id="fmt-l">{tr('p_format')}</span>
          <Radios class="grow" name="format" labelledBy="fmt-l" value={s.format} options={POPUP_FORMATS} onChange={v => patch({ format: v })} />
          {s.format==='html'&&<span class="html-format-status" role="status">{lang==='ru'?'HTML · дополнительно':'HTML · advanced'}</span>}
        </div>
        {site.kind === 'conversation' && <>
          <div class="row"><label for="chat-images">{tr('o_images')}</label><select class="field" id="chat-images" value={s.images} onChange={e=>patch({images:e.currentTarget.value as typeof s.images})}>{(['none','alt','url','download'] as const).map(v=><option value={v}>{tr(('o_img_'+v) as Key)}</option>)}</select></div>
          <label class="row">{tr('o_attachments')}<input type="checkbox" checked={!!s.attachments} onChange={e=>patch({attachments:e.currentTarget.checked})}/></label>
          <label class="row">{tr('o_links')}<input type="checkbox" checked={s.links} onChange={e=>patch({links:e.currentTarget.checked})}/></label>
        </>}
        {site.paged && (
          <div class="amount">
            <label for="amt" class="muted">{tr('p_amount')}</label>
            <output for="amt" class="num">{amountText}</output>
            <input id="amt" type="range" min="1" max="100" value={s.percent} onInput={e => patch({ percent: Number(e.currentTarget.value) })} />
          </div>
        )}
        {site.id==='4pda' && <>
          <div class="row"><label for="pda-cache">{tr('o_cache')}</label><input id="pda-cache" type="checkbox" checked={!!s.forumCache} disabled={running||!!paused} onChange={e=>patch({forumCache:e.currentTarget.checked})}/></div>
          {topicCache&&topicCache.pages>0&&<div class="row"><span class="muted small">{lang==='ru'?'В кэше':'Cached'}: {topicCache.pages} {lang==='ru'?'стр.':'pages'}</span><button class="link small" disabled={running||!!paused} onClick={()=>ask(lang==='ru'?'Удалить кэш этой темы?':'Clear this topic cache?',()=>{void Promise.all(topicCache.scopes.map(scope=>cacheRequest<void>({type:'fas/page-cache-clear',scope}))).then(()=>{setTopicCache({pages:0,scopes:[]});setCacheNote(lang==='ru'?'Кэш темы очищен':'Topic cache cleared');},e=>setCacheNote(String(e)));})}>{lang==='ru'?'Очистить':'Clear'}</button></div>}
          {cacheNote&&<p class="muted small">{cacheNote}</p>}
        </>}
        {needsToken && <p class="warn small">{tr('p_tokenNeeded')}</p>}
      </section>

      <details class="export-details">
        <summary>{lang==='ru'?'Дополнительно':'More options'}</summary>
        {isDigest && <p class="faint small format-hint">{tr(`p_repoHint_${s.format}` as Key)}</p>}
        <label class="row">{lang==='ru'?'Формат HTML':'HTML format'}<input type="checkbox" checked={s.format==='html'} onChange={event=>patch({format:event.currentTarget.checked?'html':'md'})}/></label>
        {site.kind!=='conversation'&&<label class="row">{tr('o_links')}<input type="checkbox" checked={s.links} onChange={event=>patch({links:event.currentTarget.checked})}/></label>}
        <label class="row">{tr('o_meta')}<input type="checkbox" checked={s.metaHeader} onChange={event=>patch({metaHeader:event.currentTarget.checked})}/></label>
        <div class="essential-extra-actions">
          <button type="button" class="link small" disabled={running} onClick={allTabs} title={tr('p_allTabsHint')} aria-label={tr('p_allTabs')}>{tr('p_allTabs')}</button>
          <a class="link small" href={browser.runtime.getURL('/store.html')} target="_blank" rel="noopener">{lang==='ru'?'Загрузки':'Downloads'}</a>
          <button type="button" class="link small" onClick={()=>promptPreview?.()}>{lang==='ru'?'Просмотреть промпт':'Preview prompt'}</button>
        </div>
        <p class="fname mono" title={fileHint}>{fileHint}</p>
      </details>
      <section class="save">
        <div class="actions">
          {running ? (
            <button key="stop" type="button" class="btn stop-export-btn" disabled={stopping} onClick={() => void stopExport()}
              aria-label={lang==='ru'?'Остановить сбор':'Stop export'} title={lang==='ru'?'Остановить сбор':'Stop export'}>
              <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.6" fill="currentColor"/></svg>
              {stopping ? (lang==='ru'?'Остановка…':'Stopping…') : (lang==='ru'?'Стоп':'Stop')}
            </button>
          ) : (
            <button key="save" class={store ? 'btn' : 'btn primary'} disabled={needsToken} onClick={() => go('download')}
              aria-label={tr(isDigest ? 'p_saveDigest' : 'p_save', { fmt: FORMAT_LABEL[s.format] })}
              title={tr(isDigest ? 'p_saveDigest' : 'p_save', { fmt: FORMAT_LABEL[s.format] })}>
              <IconDownload />
              {lang==='ru'?'Сохранить':'Save'}
            </button>
          )}
          <button class="btn copy-action" disabled={running || needsToken} onClick={() => go('copy')} title={tr('p_copy')} aria-label={tr('p_copy')}>
            <IconCopy />
            {tr('p_copy')}
          </button>
          <AnalysisPromptButton kind={analysisKind({marketplace:false,siteId:site.id,kind:site.kind,mode})} lang={lang} format={analysisFormat(s.format,false)} labelled shortLabel={lang==='ru'?'Для ИИ':'For AI'} previewButton={false} onPreviewAvailable={setPromptPreview}/>
        </div>
      </section>
    </div>
  ) : null;

  return (
    <main class="popup" data-pane={pane} data-site-state={store ? 'store' : market?(!MarketPanel&&!panelError?'loading':marketplaces[market].state):site===undefined?'loading':site?'ready':'unsupported'}>
      <AppHeader variant="popup" lang={lang} theme={s.theme} onTheme={theme=>patch({theme})} version={browser.runtime.getManifest().version} versionName={getManifestVersionName(browser.runtime.getManifest())} settingsLabel={tr('p_settings')} openSettings={()=>void browser.runtime.openOptionsPage()} />
      {mobile&&<nav class="mobile-workspace" aria-label={lang==='ru'?'Разделы':'Workspace'}>
        <button class="btn" disabled={typeof tabId!=='number'} onClick={()=>void browser.tabs.update(tabId!,{active:true}).catch(()=>setRevision(v=>v+1))}>{lang==='ru'?'К странице':'Back to page'}</button>
        <button class="btn" onClick={()=>void openPreparedFiles()}>{lang==='ru'?'Готовые файлы':'Prepared files'}</button>
        <button class="btn" onClick={()=>void browser.tabs.create({url:browser.runtime.getURL('/options.html')+'#monitor'})}>{lang==='ru'?'Цены':'Prices'}</button>
      </nav>}
      {mobile&&<div class="mobile-source"><span class="muted small">{tabsList.find(t=>t.id===tabId)?.title??targetOrigin??(lang==='ru'?'Исходная страница':'Source page')}</span>
        <button class="link small" onClick={()=>{if(!running){setStatus({kind:'idle',text:''});setSite(undefined);}setRevision(v=>v+1);}}>{lang==='ru'?'Обновить':'Refresh'}</button></div>}
      {mobile&&tabsList.length<2&&<button class="link small" onClick={()=>void browser.permissions.request({permissions:['tabs']}).then(granted=>{if(granted)setRevision(v=>v+1);},()=>setStatus({kind:'err',text:lang==='ru'?'Не удалось получить список вкладок':'Could not access tab list'}))}>{lang==='ru'?'Выбрать другую вкладку':'Choose another tab'}</button>}
      {mobile && tabsList.length > 1 && <div class="mobile-tab-picker">
        <label for="mobile-tab">{lang==='ru'?'Страница':'Page'}</label>
        <select id="mobile-tab" class="field" value={typeof tabId==='number'?String(tabId):''}
          disabled={status.kind==='run'} onChange={e=>{
            const next=Number(e.currentTarget.value);
            if(!Number.isSafeInteger(next))return;
            setSite(undefined);setStore(null);setMarket(null);setMode(undefined);
            setMobileReady(false);setInboxReady(false);setCopyRetry(null);setTargetOrigin(null);
            setStatus({kind:'idle',text:''});setProg(null);setPaused(null);setTabId(next);
          }}>
          {typeof tabId!=='number'&&<option value="">—</option>}
          {tabsList.map(t=><option value={t.id} title={t.url}>{t.title}</option>)}
        </select>
      </div>}
      {status.kind==='err' && targetOrigin && !store && (
        <button type="button" class="btn" onClick={()=>{
          void browser.permissions.request({origins:[targetOrigin+'/*']}).then(granted=>{
            if(!granted)return;
            setStatus({kind:'idle',text:''});setSite(undefined);setRevision(v=>v+1);
          },e=>setStatus({kind:'err',text:String((e as Error).message??e)}));
        }}>{lang==='ru'?'Разрешить доступ к сайту':'Allow access to this site'}</button>
      )}

      {market && <nav class="compact-nav" aria-label={lang==='ru'?'Разделы расширения':'Extension sections'}>
        { [['export','Экспорт','Export'],['collections','Коллекции','Collections'],['tasks','Задачи','Tasks']].map(([key,ru,en])=>{
          const badge = key==='collections' ? navCounts.collections : key==='tasks' ? navCounts.tasks : 0;
          return <button key={key} type="button" aria-pressed={pane===key} aria-controls={`popup-${key}`} onClick={()=>setPane(key!)}>
            <span>{lang==='ru'?ru:en}</span>
            {badge>0&&<span class={`nav-badge${key==='tasks'?' is-live':''}`}>{badge}</span>}
          </button>;
        }) }
      </nav>}
      <section class="source-context" aria-label={lang==='ru'?'Текущая страница':'Current page'}>
        {sourceName ? <div class={`source-identity${richIdentity?' source-identity-article':''}`}>
          <div class="source-favicon"><ProviderFavicon provider={provider} label={sourceName}/></div>
          <div class="source-name"><b>{sourceName}</b>{richIdentity&&<span class="source-kind">{sourceKind}</span>}</div>
          {richIdentity?<IconCheckCircle/>:<span class="source-kind">{sourceKind}</span>}
        </div> : <div class="where"><span>{site === null ? tr('p_unsupported') : lang==='ru'?'Определяю страницу…':'Detecting page…'}</span></div>}
        {site && <h1 class="sr-only" title={site.title || site.label}>{site.title || site.label}</h1>}
      </section>
      <div id="popup-collections" class="popup-workspace-pane" hidden={pane!=='collections'}>
        {pane==='collections'&&<ActiveWorkPanel key={pane} ru={lang==='ru'} currentMarket={market} view="collections"/>}
      </div>
      <div id="popup-tasks" class="popup-workspace-pane" hidden={pane!=='tasks'}>
        {pane==='tasks'&&<ActiveWorkPanel key={pane} ru={lang==='ru'} view="tasks"/>}
      </div>
      <div id="popup-export" class="popup-workspace-pane" hidden={pane!=='export'}>
      {store && <StorePanel key={store.store + ':' + store.id} target={store} ru={lang === 'ru'} mobile={mobile}
        onOpen={query => browser.tabs.create({ url: browser.runtime.getURL('/store.html') + '?' + query })} />}
      {market && panelError && <button class="btn" onClick={()=>setRevision(v=>v+1)}>{lang==='ru'?'Повторить загрузку панели':'Retry loading panel'}</button>}
      {market && MarketPanel && <MarketPanel key={String(tabId)+':'+revision} id={market} tabId={tabId} lang={lang}
        format={s.format==='json'||s.format==='toon'||s.format==='txt'?s.format:'md'} onFormat={format=>patch({format})} onPageKind={setMarketKind}/>}
      {!market && !store && site === null && (
        <section class="unsupported-launchpad">
          <p class="muted">{tabId === null
            ? lang === 'ru' ? 'Не удалось определить открытую страницу. Вернитесь на сайт и откройте расширение снова.'
              : 'No source tab found. Open a website and reopen the extension.'
            : tr('p_unsupportedBody')}</p>
          <div class="unsupported-actions">
            <a class="btn sm" href={browser.runtime.getURL('/store.html')} target="_blank" rel="noopener">
              <IconDownload />
              {lang === 'ru' ? 'Пакет по ссылке' : 'Package by URL'}
            </a>
            <a class="btn sm" href={browser.runtime.getURL('/options.html') + '#integrations'} target="_blank" rel="noopener">
              {lang === 'ru' ? 'Все 37 площадок' : 'All 37 sites'}
            </a>
          </div>
          <ul class="sites">
            {SITES.map(([n, d]) => (
              <li>
                <span>{n}</span>
                <span>{tr(d)}</span>
              </li>
            ))}
            <li><span>ChatGPT, Claude, Gemini, DeepSeek</span><span>{lang === 'ru' ? 'ИИ-диалоги' : 'AI chats'}</span></li>
            <li><span>Ozon, WB, AliExpress, Маркет + 20</span><span>{lang === 'ru' ? 'Товары и цены' : 'Products & prices'}</span></li>
            <li><span>Google Play, RuStore, AppGallery</span><span>APK / APKS</span></li>
            <li><span>Chrome Web Store, Firefox Add-ons, Edge Add-ons</span><span>CRX / XPI</span></li>
            {s.generic && (
              <li>
                <span>{tr('p_otherSites')}</span>
                <span>{tr('p_site_generic')}</span>
              </li>
            )}
          </ul>
        </section>
      )}

      {store && articleExportNode ? (
        <details class="store-page-text-details">
          <summary>{lang === 'ru' ? 'Текст описания со страницы' : 'Page description text'}</summary>
          {articleExportNode}
        </details>
      ) : articleExportNode}
      </div>

      {mobileReady && typeof tabId === 'number' && (
        <section class="mobile-ready">
          <button type="button" class="btn primary" onClick={() => {
            void (inboxReady?openPreparedFiles():browser.tabs.update(tabId,{active:true})).catch(e => {
              setStatus({kind:'err',text:String((e as Error).message ?? e)});
            });
          }}>{inboxReady?(lang==='ru'?'Открыть готовые файлы':'Open prepared files'):(lang==='ru'?'Открыть файл на странице':'Open prepared file on page')}</button>
        </section>
      )}
      {copyRetry !== null && <section class="mobile-ready">
        <button type="button" class="btn primary" onClick={() => {
          void copyTextToClipboard(copyRetry).then(() => {
            setCopyRetry(null); setStatus({kind:'ok',text:tr('p_copied')});
          }, e => setStatus({kind:'err',text:String((e as Error).message ?? e)}));
        }}>{lang === 'ru' ? 'Копировать готовый текст' : 'Copy prepared text'}</button>
      </section>}
      <div class="status" aria-live="polite" hidden={!running && !status.text && online}>
        {!online&&<p class="warn" role="status">{lang==='ru'?'Нет подключения к интернету. Локальные данные доступны; сетевые действия можно повторить после подключения.':'You are offline. Local data remains available; retry network actions after reconnecting.'}</p>}
        {offlineRetry&&<button type="button" class="btn primary offline-retry" disabled={!online||running} aria-label={lang==='ru'?'Повторить после восстановления сети':'Retry after reconnecting'} onClick={()=>{const pending=offlineRetry;setOfflineRetry(null);void go(pending.action,pending.options);}}>{lang==='ru'?'Повторить':'Retry'}</button>}
        {running && !!prog?.total && (
          <div class="progress" role="progressbar" aria-label={tr('p_saving')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <i style={{ width: `${pct}%` }} />
          </div>
        )}
        {status.text && (
          <p class={status.kind === 'ok' ? 'ok' : status.kind === 'err' ? 'err' : status.kind === 'paused' || status.kind === 'ready' ? 'warn' : ''}>
            {status.text}
            {running && prog && prog.total > 0 && <span class="num"> · {tr('p_progress', { done: prog.done, total: prog.total })}</span>}
          </p>
        )}
        {status.kind === 'err' && !running && (
          <button
            type="button"
            class="link small status-log-link"
            onClick={() => void browser.tabs.create({ url: browser.runtime.getURL('/options.html') + '#diagnostics' }).catch(() => {})}
          >
            {lang === 'ru' ? 'Журнал ошибок ↗' : 'Error log ↗'}
          </button>
        )}
        {running && prog?.current && <p class="muted small">{prog.current}{prog.failed?' · '+(lang==='ru'?'Ошибки: ':'Errors: ')+prog.failed:''}</p>}
        {paused && (
          <div class="paused" role="group" aria-label={tr('p_pausedTitle')}>
            <p class="faint small">{tr('p_pausedHint')}</p>
            <div class="btns">
              <button class="btn primary" onClick={() => go(paused.action, { resume: true })}>{tr('p_continue')}</button>
              {paused.skippable && <button class="btn" onClick={() => go(paused.action, { skip: true, resume: true })}>{tr('p_skip')}</button>}
              {paused.done > 0 && (
                <button class="btn" onClick={() => go(paused.action, { partial: true })}>{tr('p_savePartial')}</button>
              )}
            </div>
          </div>
        )}
      </div>

      {!market && <footer class="foot">
        {site && !store ? <>
          <a class="link" href={browser.runtime.getURL('/options.html')+'#tasks'} target="_blank" rel="noopener"><IconTasks/>{lang==='ru'?'Задачи':'Tasks'}</a>
          <a class="link" href={browser.runtime.getURL('/options.html')+'#history'} target="_blank" rel="noopener"><IconHistory/>{lang==='ru'?'История':'History'}</a>
        </> : <>
          <a class="link" href={browser.runtime.getURL('/options.html')+'#tasks'} target="_blank" rel="noopener">{lang==='ru'?'Задачи':'Tasks'}</a>
          <a class="link" href={browser.runtime.getURL('/options.html')+'#history'} target="_blank" rel="noopener">{lang==='ru'?'История':'History'}</a>
          <a class="link" href={browser.runtime.getURL('/store.html')} target="_blank" rel="noopener">{lang==='ru'?'Загрузки':'Downloads'}</a>
          <button class="link" disabled={running} onClick={allTabs} title={tr('p_allTabsHint')} aria-label={tr('p_allTabs')}>{lang==='ru'?'Все вкладки':'All tabs'}</button>
        </>}
      </footer>}
    </main>
  );
}
