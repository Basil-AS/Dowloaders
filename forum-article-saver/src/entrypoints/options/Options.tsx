import './options.css';
import { lazy, Suspense } from 'preact/compat';
import { AccentSelect } from '../../ui/ThemeToggle';
import {AppHeader} from '../../ui/AppHeader';
import {WorkspaceIcons,type WorkspaceIconName} from '../../ui/icons';
import {groupWorkspaceMarketEntries} from '../../ui/workspace-market-catalog';
import {getManifestVersionName} from '../../core/build-metadata';
import {ProviderFavicon} from '../../ui/ProviderFavicon';
import {PreparedFilesSummary} from '../../ui/PreparedFilesSummary';
import { PromptPreview, AnalysisPromptButton, PromptLanguageSelect } from '../../ui/AnalysisPromptButton';
import type { AnalysisKind } from '../../core/analysis-prompt';
import { marketplaces } from '../../core/marketplaces';
import {conversationProviders} from '../../sites/conversation-catalog';
const WatchPanel=lazy(()=>import('./WatchPanel').then(m=>({default:m.WatchPanel})));
const StoreUrlForm=lazy(()=>import('../../ui/StoreUrlForm').then(m=>({default:m.StoreUrlForm})));
import { CachePanel } from './CachePanel';
import { RecoveryPanel } from './RecoveryPanel';
import {BackupPanel} from './BackupPanel';
import { DiagnosticsPanel } from '../popup/DiagnosticsPanel';
import { ActiveWorkPanel } from '../popup/ActiveWorkPanel';
import { WorkspaceOverview } from './WorkspaceOverview';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { browser } from 'wxt/browser';
import { DEFAULT_SETTINGS, ghToken, history as historyStore, sanitizeSettings } from '../../core/settings';
import { buildFilename } from '../../core/filename';
import { EXT, FORMAT_LABEL, FORMATS } from '../../core/format';
import { deliverExport,openPreparedFiles } from '../../core/export-delivery';
import { count, type Key } from '../../core/i18n';
import type { ImageMode, Lang, OzonOptions, Settings, Theme } from '../../core/types';
import { Radios } from '../../ui/Radios';
import { fmtWhen, useConfirm, useHistoryState, useSettings } from '../../ui/hooks';
import {HistoryList} from '../../ui/HistoryList';
import {AsyncState} from '../../ui/AsyncState';
import {useConfirmDialog} from '../../ui/ConfirmDialog';

type BoolKey = 'comments' | 'attachments' | 'links' | 'code' | 'quotes' | 'metaHeader' | 'generic' | 'history';
const TOKENS = ['{date}', '{time}', '{site}', '{title}', '{id}', '{count}'];
const COMMUNITY_ROWS:{id:string;name:string;icon:string;group:'article'|'forum'|'github';href:string}[]=[
  {id:'habr',name:'Хабр',icon:'habr',group:'article',href:'#content'},
  {id:'reddit',name:'Reddit',icon:'reddit',group:'article',href:'#content'},
  {id:'fourpda',name:'4PDA',icon:'fourpda',group:'forum',href:'#cache'},
  {id:'discourse',name:'Discourse',icon:'discourse',group:'forum',href:'#content'},
  {id:'ntc',name:'NTCParty',icon:'ntc',group:'forum',href:'#content'},
  {id:'xda',name:'XDA',icon:'xda',group:'forum',href:'#content'},
  {id:'github',name:'GitHub',icon:'github',group:'github',href:'#github'},
];

function Setting(props: { label: string; hint?: string; stack?: boolean; labelId?: string; children: ComponentChildren; for?: string }) {
  return (
    <div class={`setting${props.stack ? ' stack' : ''}`}>
      {props.for
        ? <label class="label" for={props.for}>{props.label}</label>
        : <span class="label" id={props.labelId}>{props.label}</span>}
      {props.hint && <p class="hint">{props.hint}</p>}
      <div class="ctl">{props.children}</div>
    </div>
  );
}

const settingsSections = ['appearance','content','file-settings','network','ozon','github','data','cache','recovery','about'];
const workspaceSections = ['overview','integrations','tasks','collections','prompts','history','monitor','diagnostics','downloads','files'];
const readSection = () => {
  const id = location.hash.slice(1);
  return [...settingsSections,...workspaceSections].includes(id) ? id : 'appearance';
};

export function Options() {
  const { s, lang, patch, tr, replace } = useSettings();
  const [section, setSection] = useState(readSection);
  const history=useHistoryState(Infinity,['overview','history','data'].includes(section)),hist=history.entries;
  const [historyNote,setHistoryNote]=useState('');
  const ask=useConfirmDialog();
  const monitor = section === 'monitor';
  const diagnostics = section === 'diagnostics';
  const [filter,setFilter]=useState('');
  const [kind,setKind]=useState<AnalysisKind>('article');
  const [promptLang,setPromptLang]=useState<Lang>(lang);
  const extra=['overview','integrations','tasks','collections','prompts','history','downloads','files'].includes(section);

  useEffect(() => {
    const change = () => setSection(readSection());
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);

  useEffect(() => setPromptLang(lang), [lang]);

  useEffect(() => { window.scrollTo(0,0); }, [section]);
  const [saved, setSaved] = useState(false);
  const [note, setNote] = useState('');
  const [resetArmed, confirmReset] = useConfirm();
  const [shortcut, setShortcut] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [tokenReady, setTokenReady] = useState(false);
  const tokenWrites = useRef(Promise.resolve());
  const tpl = useRef<HTMLInputElement>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if(section==='github'){
      setTokenReady(false);
      let active=true;
      void tokenWrites.current.catch(()=>{}).then(()=>ghToken.get()).then(value=>{if(active)setToken(value);},()=>{if(active)setNote(lang==='ru'?'Не удалось прочитать токен':'Could not read token');}).finally(()=>{if(active)setTokenReady(true);});
      return ()=>{active=false;};
    }
    if(section==='about')void browser.commands?.getAll().then(cs=>setShortcut(cs.find(c=>c.name==='save-page')?.shortcut||''));
  }, [section,lang]);
  useEffect(()=>()=>clearTimeout(timer.current),[]);

  if (!s) return null;
  const set = (p: Partial<Settings>) => {
    patch(p);
    setSaved(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaved(false), 1400);
  };
  const toggle = (k: BoolKey, label: Key, hint?: Key) => (
    <Setting label={tr(label)} hint={hint && tr(hint)} for={`o-${k}`}>
      <span class="switch">
        <input id={`o-${k}`} type="checkbox" role="switch" checked={s[k]} onChange={e => set({ [k]: e.currentTarget.checked })} />
        <i />
      </span>
    </Setting>
  );
  const number = (k: 'percent' | 'maxDepth' | 'concurrency' | 'delayMs', label: Key, hint: Key | undefined, min: number, max: number) => (
    <Setting label={tr(label)} hint={hint && tr(hint)} for={`o-${k}`}>
      <input id={`o-${k}`} class="field" type="number" min={min} max={max} value={s[k]} onChange={e => set({ [k]: Number(e.currentTarget.value) })} />
    </Setting>
  );

  const ozonNumber = (key: keyof OzonOptions, titleRu: string, titleEn: string, min: number, max: number) => (
    <Setting label={lang === 'ru' ? titleRu : titleEn} for={`o-ozon-${key}`}>
      <input id={`o-ozon-${key}`} class="field" type="number" min={min} max={max}
        value={s.ozon[key]}
        onChange={e => set({ ozon: { ...s.ozon, [key]: Number(e.currentTarget.value) } })} />
    </Setting>
  );

  const preview = buildFilename(s.filenameTemplate, { title: lang === 'ru' ? 'Заголовок статьи' : 'Article title', site: 'habr.com', id: '1021392', count: 249 }, EXT[s.format]);
  const addToken = (tok: string) => {
    const el = tpl.current;
    const at = el?.selectionStart ?? s.filenameTemplate.length;
    set({ filenameTemplate: s.filenameTemplate.slice(0, at) + tok + s.filenameTemplate.slice(el?.selectionEnd ?? at) });
  };

  const download=(name:string,data:unknown)=>void deliverExport(JSON.stringify(data,null,2),name,'json').then(r=>{if(r.inboxId)void openPreparedFiles();});
  const importSettings = async (file: File) => {
    try {
      const j = JSON.parse(await file.text());
      if (typeof j !== 'object' || j === null || !('format' in j)) throw new Error('bad');
      replace(sanitizeSettings(j));
      setNote(tr('o_imported'));
    } catch {
      setNote(tr('o_importError'));
    }
  };

  const version = browser.runtime.getManifest().version;
  const sections: [string,string][] = [
    ['appearance', tr('o_appearance')], ['content', tr('o_content')], ['file-settings', tr('o_files')],
    ['network', tr('o_network')], ['ozon', lang === 'ru' ? 'Маркетплейсы' : 'Marketplaces'],
    ['github', tr('o_github')], ['data', tr('o_data')], ['cache', tr('o_cache')], ['recovery', lang==='ru'?'Восстановление':'Recovery'], ['about', tr('o_about')],
  ];
  const ru=lang==='ru';
  const pages=[
    ['overview','Обзор','Overview','overview'],
    ['integrations','Интеграции','Integrations','integrations'],
    ['collections','Коллекции','Collections','collections'],
    ['tasks','Задачи','Tasks','tasks'],
    ['monitor','Мониторинг цен','Price watch','monitor'],
    ['prompts','ИИ и промпты','AI prompts','prompts'],
    ['history','История','History','history'],
    ['files','Файлы','Files','files'],
    ['appearance','Оформление','Appearance','appearance'],
    ['content','Настройки','Settings','settings'],
    ['diagnostics','Диагностика','Diagnostics','diagnostics']
  ] as const;
  const current=settingsSections.includes(section)&&section!=='appearance'?'content':section;
  const groups = [
    {label:'', ids:['overview','integrations','collections','tasks','monitor','prompts','history','files','appearance','content','diagnostics']},
  ];
  const navPages: [string,string,string,WorkspaceIconName][] = [
    ...pages.map(([id,r,e,icon]):[string,string,string,WorkspaceIconName]=>[id,r,e,icon]),
    ...sections.filter(([id])=>!pages.some(page=>page[0]===id)).map(([id,label]):[string,string,string,WorkspaceIconName]=>[id,label,label,'settings']),
  ];
  const settingsTabGroups = [
    {label:ru?'Основные':'General', ids:['content']},
    {label:ru?'Экспорт':'Export', ids:['file-settings']},
    {label:ru?'Сеть':'Network', ids:['network','ozon']},
    {label:ru?'Данные':'Data', ids:['github','data','cache','recovery','about']},
  ];
  const inSettings=settingsSections.includes(section)&&section!=='appearance';
  const activeSettingsGroup=settingsTabGroups.find(group=>group.ids.includes(section));
  type IntegrationItem={id:string;name:string;group:string;href:string;icon?:string};
  const marketplaceRows=Object.entries(marketplaces).map(([id,m])=>({id,name:m.label,group:ru?'Товары':'Products',href:'#ozon'}));
  const marketplaceCatalog=groupWorkspaceMarketEntries(marketplaceRows);
  const integrationGroups:{key:string;label:string;items:IntegrationItem[]}[]=[
    ...marketplaceCatalog.groups.map(group=>({
      key:group.key,
      label:group.key==='russia'?(ru?'Магазины · Россия':'Stores · Russia'):(ru?'Магазины · UAE':'Stores · UAE'),
      items:group.items,
    })),
    ...(marketplaceCatalog.unassigned.length?[{key:'other-markets',label:ru?'Другие магазины':'Other stores',items:marketplaceCatalog.unassigned}]:[]),
    {key:'community',label:ru?'Сообщества и разработка':'Community & development',items:COMMUNITY_ROWS.map(item=>({...item,group:item.group==='github'?'GitHub':item.group==='forum'?(ru?'Форумы':'Forums'):(ru?'Статьи':'Articles')}))},
    {key:'ai',label:ru?'ИИ и сервисы':'AI & services',items:Object.values(conversationProviders).map(p=>({id:p.id,name:p.name,group:ru?'Диалоги':'Conversations',href:'#prompts'}))},
    {key:'stores',label:ru?'Магазины приложений и расширений':'App and extension stores',items:[
      {id:'googleplay',name:'Google Play',group:'APK / APKS',href:browser.runtime.getURL('/store.html')},
      {id:'rustore',name:'RuStore',group:'APK / APKS',href:browser.runtime.getURL('/store.html')},
      {id:'appgallery',name:'AppGallery',group:'APK',href:browser.runtime.getURL('/store.html')},
      {id:'chromewebstore',name:'Chrome Web Store',group:'CRX',href:browser.runtime.getURL('/store.html')},
      {id:'firefoxaddons',name:'Firefox Add-ons',group:'XPI',href:browser.runtime.getURL('/store.html')},
      {id:'edgeaddons',name:'Edge Add-ons',group:'CRX',href:browser.runtime.getURL('/store.html')},
    ]},
  ].map(group=>({...group,items:(group.items as IntegrationItem[]).filter(item=>(item.name+' '+item.group+' '+item.id).toLowerCase().includes(filter.trim().toLowerCase()))})).filter(group=>group.items.length);
  return (
    <main class={`opt options-workspace${monitor ? ' monitoring' : diagnostics?' diagnostics-mode':''}`}>
      <AppHeader variant="workspace" lang={lang} theme={s.theme} onTheme={theme=>set({theme})} onSettings={()=>{location.hash='appearance';}} version={version} versionName={getManifestVersionName(browser.runtime.getManifest())} subtitle={!extra&&!monitor&&!diagnostics?tr('o_title'):undefined}
        status={<span class={`saved${saved ? ' on' : ''}`} role="status">{saved ? tr('o_saved') : ''}</span>}/>
      <aside class="sidebar">
        <div class="workspace-tabs" role="navigation" aria-label={ru?'Разделы':'Workspace'}>
          {groups.map(group=><div class="workspace-group" key={group.label}>
            {group.ids.flatMap(id=>{
              const [route,r,e,icon]=navPages.find(page=>page[0]===id)!;
              const Icon=WorkspaceIcons[icon];
              return [route==='appearance'?<div class="workspace-nav-divider" role="separator" aria-hidden="true" key="settings-divider"/>:null,
                <a href={'#'+route} key={route} aria-current={current===route?'page':undefined}>
                  <Icon size={16} strokeWidth={1.6} aria-hidden="true"/>{ru?r:e}
                </a>];
            })}
          </div>)}
        </div>
      </aside>

      <div class={`settings-body${inSettings||section==='appearance'?' settings-form':''}`}>
        {inSettings&&<>
          <h2 class="settings-title">{ru?'Настройки':'Settings'}</h2>
          <nav class="settings-subnav" aria-label={ru?'Группы настроек':'Settings groups'}>
            {settingsTabGroups.map(group=><div class="settings-subnav-group" key={group.label}>
              <a class="settings-category" href={'#'+group.ids[0]} aria-current={group===activeSettingsGroup?'page':undefined}>{group.label}</a>
            </div>)}
          </nav>
          {activeSettingsGroup&&activeSettingsGroup.ids.length>1&&<nav class="settings-routes" aria-label={ru?'Разделы настроек':'Settings sections'}>
            {activeSettingsGroup.ids.map(id=>{
              const entry=sections.find(([key])=>key===id);
              if(!entry)return null;
              return <a class="settings-subnav-link" href={'#'+id} aria-current={section===id?'page':undefined} key={id}>{entry[1]}</a>;
            })}
          </nav>}
        </>}
        {extra && <section id={section}>
          <h2>{pages.find(([id])=>id===section)?.[ru?1:2]}</h2>
          {section==='overview'&&<>
            <WorkspaceOverview ru={ru} history={history}/>
          </>}
          {section==='integrations'&&(()=>{
            const totalIntegrations=Object.keys(marketplaces).length+COMMUNITY_ROWS.length+Object.keys(conversationProviders).length+6;
            const matchedIntegrations=integrationGroups.reduce((sum,group)=>sum+group.items.length,0);
            return <>
              <div class="integrations-toolbar">
                <input class="field" type="search" aria-label={ru?'Поиск интеграций':'Search integrations'} placeholder={ru?'Сайт или категория':'Site or category'} value={filter} onInput={e=>setFilter(e.currentTarget.value)}/>
                <span class="integrations-count num" aria-live="polite">{filter.trim()?`${matchedIntegrations} / ${totalIntegrations}`:String(totalIntegrations)}</span>
              </div>
              {integrationGroups.length?integrationGroups.map(group=><section class="integration-group" key={group.key} aria-label={group.label}>
                <h3>{group.label}</h3>
                {group.items.map(item=><a class="catalog-row integration" href={item.href} key={item.id}>
                  <ProviderFavicon provider={item.icon??item.id} label={item.name}/>
                  <span class="integration-name"><strong>{item.name}</strong><small>{item.group}</small></span>
                  <span class="integration-chevron" aria-hidden="true">›</span>
                </a>)}
              </section>):<p class="muted">{ru?'Ничего не найдено':'No matches'}</p>}
            </>;
          })()}
          {section==='prompts'&&<>
            <div class="prompts-toolbar">
              <label class="prompt-field">
                <span>{ru?'Материал':'Material'}</span>
                <select class="field" aria-label={ru?'Материал':'Material'} value={kind} onChange={e=>setKind(e.currentTarget.value as AnalysisKind)}>
                  {['article','conversation','discussion','commerce','repository','auto'].map((k,i)=><option value={k}>{ru?['Статья','Диалог','Обсуждение','Товары','Репозиторий','Авто'][i]:k}</option>)}
                </select>
              </label>
              <PromptLanguageSelect lang={lang} value={promptLang} onChange={setPromptLang}/>
              <div class="prompt-format-pill">
                <span>{ru?'Формат':'Format'}</span>
                <strong>{FORMAT_LABEL[s.format]}</strong>
              </div>
              <div class="prompts-toolbar-actions">
                <AnalysisPromptButton kind={kind} lang={lang} promptLang={promptLang} format={s.format} labelled/>
              </div>
            </div>
            <PromptPreview kind={kind} lang={lang} promptLang={promptLang} format={s.format}/>
          </>}
          {section==='files'&&<>
            <PreparedFilesSummary lang={lang} downloadsHref="#downloads"/>
          </>}
          {section==='downloads'&&<>
            <p class="muted small">{ru?'Скачивание APK, APKS, CRX и XPI по ссылке магазина без установки пакета.':'Download APK, APKS, CRX and XPI from a store listing without installing the package.'}</p>
            <Suspense fallback={<AsyncState kind="loading">{ru?'Загрузка…':'Loading…'}</AsyncState>}>
              <StoreUrlForm lang={lang} onTarget={target=>{location.href=browser.runtime.getURL('/store.html')+'?'+new URLSearchParams({store:target.store,id:target.id}).toString();}}/>
            </Suspense>
            <div class="catalog-row"><span>Google Play · RuStore · AppGallery</span><span class="muted">APK / APKS</span></div>
            <div class="catalog-row"><span>Chrome Web Store · Edge Add-ons</span><span class="muted">CRX</span></div>
            <div class="catalog-row"><span>Firefox Add-ons</span><span class="muted">XPI</span></div>
            <p class="muted small">{ru?'Подготовленные экспорты находятся отдельно.':'Prepared exports are stored separately.'} <a class="link" href={browser.runtime.getURL('/files.html')}>{ru?'Готовые файлы':'Prepared files'}</a></p>
          </>}
          {section==='history'&&<>
            {history.status==='loading'?<AsyncState kind="loading">{ru?'Загрузка истории…':'Loading history…'}</AsyncState>:
              history.status==='error'?<AsyncState kind="error" action={history.retry} actionLabel={ru?'Повторить':'Retry'}>{ru?'Не удалось загрузить историю.':'Could not load history.'}</AsyncState>:
              <HistoryList entries={hist} lang={lang} onExport={()=>download('history.json',hist)}
                onClear={()=>ask(ru?'Очистить всю историю сохранений?':'Clear all saved history?',()=>{void historyStore.clear().then(()=>setHistoryNote(''),()=>setHistoryNote(ru?'Не удалось очистить историю':'Could not clear history'));},ru?'Очистить':'Clear')}/>}
            {historyNote&&<p class="err small" role="status">{historyNote}</p>}
          </>}
          {(section==='collections'||section==='tasks')&&<ActiveWorkPanel key={section} view={section} ru={ru}/>}
        </section>}
        {monitor && <Suspense fallback={<AsyncState kind="loading">{ru?'Загрузка мониторинга…':'Loading price watch…'}</AsyncState>}><WatchPanel ru={ru}/></Suspense>}
        {diagnostics&&<section id="diagnostics"><h2>{lang==='ru'?'Задачи и журнал':'Tasks and log'}</h2><ActiveWorkPanel ru={lang==='ru'}/><DiagnosticsPanel ru={lang==='ru'} standalone/></section>}
        {section==='appearance'&&<section id="appearance" class="appearance-settings">
          <h2>{tr('o_appearance')}</h2>
          <div class="appearance-theme">
            <label for="o-theme">{tr('o_theme')}</label>
            <select id="o-theme" class="field" value={s.theme} onChange={e=>set({theme:e.currentTarget.value as Theme})}>
              <option value="system">{tr('o_theme_system')}</option>
              <option value="light">{tr('o_theme_light')}</option>
              <option value="dark">{tr('o_theme_dark')}</option>
            </select>
          </div>
          <AccentSelect lang={lang} settings={s} onChange={set}/>
        </section>}

        {section==='content'&&<section id="content">
          <h2>{tr('o_content')}</h2>
          <p class="muted">{tr('o_econ')}</p>
          <Setting label={tr('o_language')} hint={ru?'Язык интерфейса':'Interface language'} for="o-lang">
            <select id="o-lang" class="field" value={s.lang} onChange={e => set({ lang: e.currentTarget.value as Settings['lang'] })}>
              <option value="auto">{tr('o_lang_auto')}</option>
              <option value="ru">Русский</option>
              <option value="en">English</option>
            </select>
          </Setting>
          {toggle('comments', 'o_comments', 'o_commentsHint')}
          {toggle('links', 'o_links', 'o_linksHint')}
          <Setting label={tr('o_images')} labelId="o-images-label" stack hint={tr('o_imagesHint')}>
            <Radios<ImageMode> name="images" labelledBy="o-images-label" value={s.images} onChange={v => set({ images: v })} options={[['none', tr('o_img_none')], ['alt', tr('o_img_alt')], ['url', tr('o_img_url')], ['download', tr('o_img_download')]]} />
          </Setting>
          {toggle('attachments', 'o_attachments')}
          {toggle('code', 'o_code', 'o_codeHint')}
          {toggle('quotes', 'o_quotes', 'o_quotesHint')}
          {toggle('metaHeader', 'o_meta', 'o_metaHint')}
          {toggle('generic', 'o_generic', 'o_genericHint')}
          {number('percent', 'o_amount', 'o_amountHint', 1, 100)}
          {number('maxDepth', 'o_depth', 'o_depthHint', 0, 50)}
          <Setting label={tr('o_minScore')} hint={tr('o_minScoreHint')} for="o-minScore">
            <input id="o-minScore" class="field" type="number" value={s.minScore ?? ''} onChange={e => set({ minScore: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) })} />
          </Setting>
        </section>}

        {section==='file-settings'&&<section id="file-settings">
          <h2>{tr('o_files')}</h2>
          <Setting label={tr('o_format')} labelId="o-format-label" stack>
            <Radios name="format" labelledBy="o-format-label" value={s.format} onChange={v => set({ format: v })} options={FORMATS} />
          </Setting>
          <div class="btn-row"><button class="btn" onClick={()=>void openPreparedFiles()}>{ru?'Готовые файлы':'Prepared files'}</button><a class="btn" href="#downloads">{ru?'Скачать пакет по ссылке':'Download package by URL'}</a></div>
          <Setting label={tr('o_template')} hint={tr('o_templateHint')} stack for="o-tpl">
            <input id="o-tpl" ref={tpl} class="field mono wide" type="text" value={s.filenameTemplate} onChange={e => set({ filenameTemplate: e.currentTarget.value })} />
            <div class="chips">
              {TOKENS.map(tok => (
                <button type="button" class="chip" onClick={() => addToken(tok)}>{tok}</button>
              ))}
            </div>
            <p class="preview"><span class="faint">{tr('o_preview')}: </span><span class="mono">{preview}</span></p>
          </Setting>
        </section>}

        {section==='network'&&<section id="network">
          <h2>{tr('o_network')}</h2>
          {number('concurrency', 'o_concurrency', 'o_concurrencyHint', 1, 8)}
          {number('delayMs', 'o_delay', undefined, 0, 5000)}
        </section>}

        {section==='ozon'&&<section id="ozon">
          <h2>{lang === 'ru' ? 'Маркетплейсы: Ozon и AliExpress' : 'Marketplaces: Ozon and AliExpress'}</h2>
          <p class="muted">{lang === 'ru'
            ? 'Сбор товаров из поиска, категорий и страниц продавцов. Параметры применяются к следующим запросам без перезапуска. Ozon использует ограниченный пул запросов; при ограничениях площадки сбор приостанавливается.'
            : 'Capture products from search, categories and seller listings. Changes apply to subsequent requests without restarting. Ozon uses a bounded request pool; site restrictions pause collection.'}</p>
          {ozonNumber('queueLimit', 'Лимит сохранённой очереди товаров', 'Durable pending product limit', 48, 10000)}
          {ozonNumber('batchSize', 'Товаров в одной порции', 'Products per batch', 8, 512)}
          {ozonNumber('listingConcurrency', 'Ozon: параллельных карточек', 'Ozon: concurrent product reads', 1, 4)}
          {ozonNumber('requestIntervalMs', 'Интервал запуска запросов (мс)', 'Request start interval (ms)', 1200, 10000)}
          {ozonNumber('failureLimit', 'Ошибок подряд до остановки', 'Consecutive errors before pause', 1, 5)}
          <p class="hint">{lang === 'ru'
            ? 'По умолчанию: очередь 192, порция 24, 2 карточки Ozon одновременно, общий интервал запуска 1800 мс, 3 ошибки. На Android не более одного запроса. AliExpress сохраняет последовательный сбор с отдельной загрузкой профилей магазинов.'
            : 'Default: queue 192, batch 24, 2 concurrent Ozon reads, global start interval 1800 ms, 3 errors. Android uses at most one request. AliExpress retains sequential collection and unique store-profile reads.'}</p>
        </section>}

        {section==='github'&&<section id="github">
          <h2>{tr('o_github')}</h2>
          <p class="muted">{tr('o_ghIntro')}</p>
          <Setting label={tr('o_ghToken')} hint={tr('o_ghTokenHint')} stack for="o-ghtoken">
            <input
              id="o-ghtoken"
              disabled={!tokenReady}
              class="field mono wide"
              type="password"
              autocomplete="off"
              spellcheck={false}
              placeholder="github_pat_… / ghp_…"
              value={token}
              onInput={e => {
                const value = e.currentTarget.value;
                setToken(value);
                tokenWrites.current = tokenWrites.current.catch(() => {}).then(() => ghToken.set(value));
                set({});
              }}
            />
            <p class="small mt-s">
              <a class="link" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{tr('o_ghTokenLink')}</a>
            </p>
          </Setting>
          <Setting label={tr('o_ghState')} for="o-ghstate">
            <select id="o-ghstate" class="field" value={s.github.state} onChange={e => set({ github: { ...s.github, state: e.currentTarget.value as typeof s.github.state } })}>
              {(['all', 'open', 'closed'] as const).map(v => (
                <option value={v}>{tr(`state_${v}` as Key)}</option>
              ))}
            </select>
          </Setting>
          <Setting label={tr('o_ghMaxItems')} for="o-ghitems">
            <input id="o-ghitems" class="field" type="number" min={10} max={5000} value={s.github.maxItems} onChange={e => set({ github: { ...s.github, maxItems: Number(e.currentTarget.value) } })} />
          </Setting>
          <Setting label={tr('o_ghMaxFile')} for="o-ghfile">
            <input id="o-ghfile" class="field" type="number" min={1} max={5000} value={s.github.maxFileKb} onChange={e => set({ github: { ...s.github, maxFileKb: Number(e.currentTarget.value) } })} />
          </Setting>
          <Setting label={tr('o_ghInclude')} hint={tr('o_ghMasksHint')} stack for="o-ghinc">
            <textarea id="o-ghinc" class="field mono wide area" rows={3} spellcheck={false} value={s.github.include} onChange={e => set({ github: { ...s.github, include: e.currentTarget.value } })} />
          </Setting>
          <Setting label={tr('o_ghExclude')} stack for="o-ghexc">
            <textarea id="o-ghexc" class="field mono wide area" rows={3} spellcheck={false} value={s.github.exclude} onChange={e => set({ github: { ...s.github, exclude: e.currentTarget.value } })} />
          </Setting>
        </section>}

        {section==='data'&&<section id="data">
          <h2>{tr('o_data')}</h2>
          <BackupPanel ru={ru}/>
          {toggle('history', 'o_history')}
          {history.status==='error'&&<AsyncState kind="error" action={history.retry} actionLabel={ru?'Повторить':'Retry'}>{ru?'Не удалось загрузить историю.':'Could not load history.'}</AsyncState>}
          <div class="btn-row">
            <button class="btn sm" disabled={!hist.length} onClick={() => download('forum-article-saver-history.json', hist)}>{tr('o_exportHistory')}</button>
            <button class="btn sm" disabled={!hist.length||history.status!=='ready'} onClick={()=>ask(ru?'Очистить всю историю сохранений?':'Clear all saved history?',()=>{void historyStore.clear().then(()=>setNote(''),()=>setNote(ru?'Не удалось очистить историю':'Could not clear history'));},ru?'Очистить':'Clear')}>{tr('o_clearHistory')}</button>
          </div>
          {hist.length > 0 && (
            <>
              <p class="faint mt">{tr('o_historyCount', { n: hist.length })}</p>
              <ul class="hist-list">
                {hist.slice(0, 20).map(h => (
                  <li>
                    <a href={h.url} target="_blank" rel="noreferrer">{h.title || h.url}</a>
                    <div class="faint small">{h.site} · {FORMAT_LABEL[h.format]} · {h.count ? count(lang, h.count, 'items') + ' · ' : ''}{fmtWhen(h.ts, lang)}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div class="btn-row spaced">
            <button class="btn sm" onClick={() => download('forum-article-saver-settings.json', s)}>{tr('o_exportSettings')}</button>
            <label class="btn sm">
              {tr('o_importSettings')}
              <input type="file" accept="application/json,.json" class="sr" onChange={e => { const f = e.currentTarget.files?.[0]; if (f) void importSettings(f); e.currentTarget.value = ''; }} />
            </label>
            <button class={`btn sm${resetArmed ? ' danger' : ''}`} onClick={() => confirmReset() && replace({ ...DEFAULT_SETTINGS })}>
              {resetArmed ? tr('o_resetSure') : tr('o_reset')}
            </button>
          </div>
          {note && <p class="muted mt" role="status">{note}</p>}
        </section>}
        {section==='cache'&&<CachePanel lang={lang} enabled={!!s.forumCache} onChange={forumCache=>set({forumCache})}/>}{section==='recovery'&&<RecoveryPanel ru={ru}/>}
        {section==='about'&&<section id="about">
          <h2>{tr('o_about')}</h2>
          <dl class="kv">
            <dt>{tr('o_version')}</dt>
            <dd class="mono">{version}</dd>
            <dt>{tr('o_shortcut')}</dt>
            <dd>
              {shortcut ? <kbd>{shortcut}</kbd> : <span class="muted">{tr('o_shortcutNone')}</span>}
              <div class="faint small mt-s">{tr('o_shortcutHow')}</div>
            </dd>
            <dt>{tr('o_sites')}</dt>
            <dd>
              <div>{ru ? 'Статьи и форумы (7)' : 'Articles & forums (7)'} <span class="faint">· Хабр, Reddit, 4PDA, Discourse, NTC.party, XDA, GitHub</span></div>
              <div>{ru ? 'ИИ-диалоги (5)' : 'AI chats (5)'} <span class="faint">· ChatGPT, Claude, Gemini, DeepSeek, AI Studio</span></div>
              <div>{ru ? 'Маркетплейсы РФ и цифровые товары (12)' : 'RU marketplaces & digital goods (12)'} <span class="faint">· Ozon, WB, AliExpress, Яндекс Маркет/Лавка, DNS, Ситилинк, GGsel, Plati…</span></div>
              <div>{ru ? 'Маркетплейсы ОАЭ (7)' : 'UAE marketplaces (7)'} <span class="faint">· Amazon.ae, noon, Carrefour UAE, Sharaf DG, Emax, Jumbo, Virgin</span></div>
              <div>{ru ? 'Магазины приложений и расширений (6)' : 'App & extension stores (6)'} <span class="faint">· Google Play, RuStore, AppGallery, CWS, AMO, Edge</span></div>
              <div class="mt-s"><a class="link" href="#integrations">{ru ? 'Открыть все 37 интеграций' : 'Browse all 37 integrations'}</a></div>
            </dd>
            <dt>{tr('o_source')}</dt>
            <dd><a class="link" href="https://github.com/Basil-AS/Dowloaders" target="_blank" rel="noreferrer">github.com/Basil-AS/Dowloaders</a></dd>
          </dl>
        </section>}
      </div>
    </main>
  );
}
