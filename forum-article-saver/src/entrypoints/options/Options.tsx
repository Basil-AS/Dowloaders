import './options.css';
import { WatchPanel } from './WatchPanel';
import { CachePanel } from './CachePanel';
import { RecoveryPanel } from './RecoveryPanel';
import { DiagnosticsPanel } from '../popup/DiagnosticsPanel';
import { ActiveWorkPanel } from '../popup/ActiveWorkPanel';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { browser } from 'wxt/browser';
import { DEFAULT_SETTINGS, ghToken, history as historyStore, sanitizeSettings } from '../../core/settings';
import { buildFilename } from '../../core/filename';
import { EXT, FORMAT_LABEL, FORMATS } from '../../core/format';
import { deliverExport,openPreparedFiles } from '../../core/export-delivery';
import { count, type Key } from '../../core/i18n';
import type { ImageMode, OzonOptions, Settings, Theme } from '../../core/types';
import { Radios } from '../../ui/Radios';
import { fmtWhen, useConfirm, useHistory, useSettings } from '../../ui/hooks';

type BoolKey = 'comments' | 'attachments' | 'links' | 'code' | 'quotes' | 'metaHeader' | 'generic' | 'history';
const TOKENS = ['{date}', '{time}', '{site}', '{title}', '{id}', '{count}'];
const SITE_ROWS = [['Хабр', 'habr.com'], ['Reddit', 'reddit.com'], ['4PDA', '4pda.to'], ['Discourse', 'ntc.party, meta.discourse.org …']];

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

export function Options() {
  const { s, lang, patch, tr, replace } = useSettings();
  const hist = useHistory();
  const [section, setSection] = useState(() => location.hash.slice(1) || 'appearance');
  const monitor = section === 'monitor';
  const diagnostics = section === 'diagnostics';
  const [visibleSection, setVisibleSection] = useState(section);

  useEffect(() => {
    const change = () => setSection(location.hash.slice(1) || 'appearance');
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);

  const ready = !!s;
  useEffect(() => {
    if (!ready || monitor || diagnostics) return;
    if (location.hash) document.getElementById(section)?.scrollIntoView();
    const sections = Array.from(document.querySelectorAll<HTMLElement>('.settings-body > section[id]'));
    let frame = 0;
    const update = () => {
      frame = 0;
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const current = atEnd ? sections.at(-1) : sections.filter(item => item.getBoundingClientRect().top <= 90).at(-1);
      setVisibleSection(current?.id ?? 'appearance');
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); };
  }, [ready, section, monitor, diagnostics]);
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
    void ghToken.get().then(setToken, () => setNote(lang === 'ru' ? 'Не удалось прочитать токен' : 'Could not read token')).finally(() => setTokenReady(true));
    void browser.commands?.getAll().then(cs => setShortcut(cs.find(c => c.name === 'save-page')?.shortcut || ''));
  }, []);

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
  const sections = [
    ['appearance', tr('o_appearance')], ['content', tr('o_content')], ['files', tr('o_files')],
    ['network', tr('o_network')], ['ozon', lang === 'ru' ? 'Маркетплейсы' : 'Marketplaces'],
    ['github', tr('o_github')], ['data', tr('o_data')], ['cache', tr('o_cache')], ['recovery', lang==='ru'?'Восстановление':'Recovery'], ['about', tr('o_about')],
  ];
  const sectionLabel = lang === 'ru' ? 'Раздел настроек' : 'Settings section';
  return (
    <main class={`opt options-workspace${monitor ? ' monitoring' : diagnostics?' diagnostics-mode':''}`}>
      <header class="opt-head">
        <div class="workspace-title">
          <img src={browser.runtime.getURL('/icons/48.png')} width="36" height="36" alt="" />
          <h1>{monitor || diagnostics ? 'Forum & Article Saver' : tr('o_title')}</h1>
        </div>
        <span class={`saved${saved ? ' on' : ''}`} role="status">{saved ? tr('o_saved') : ''}</span>
        <div class="workspace-tabs" role="navigation" aria-label={lang === 'ru' ? 'Страницы расширения' : 'Extension pages'}>
          <a href="#appearance" aria-current={!monitor&&!diagnostics?'page':undefined}>{lang==='ru'?'Настройки':'Settings'}</a>
          <a href="#monitor" aria-current={monitor?'page':undefined}>{lang==='ru'?'Мониторинг цен':'Price watch'}</a>
          <a href="#diagnostics" aria-current={diagnostics?'page':undefined}>{lang==='ru'?'Диагностика':'Diagnostics'}</a>
        </div>
      </header>

      {!monitor && !diagnostics && <nav class="section-nav" aria-label={sectionLabel}>
        <label for="jump-section">{sectionLabel}</label>
        <select id="jump-section" class="field" value={visibleSection} onChange={event => {
          const id = event.currentTarget.value;
          if (location.hash === '#' + id) document.getElementById(id)?.scrollIntoView();
          else location.hash = id;
        }}>{sections.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <div class="section-links">
          {sections.map(([id, label]) => <a key={id} href={'#' + id}
            aria-current={visibleSection === id ? 'location' : undefined}>{label}</a>)}
        </div>
      </nav>}

      <div class="settings-body">
        {monitor && <WatchPanel ru={lang==="ru"}/>}
        {diagnostics&&<section id="diagnostics"><h2>{lang==='ru'?'Задачи и журнал':'Tasks and log'}</h2><ActiveWorkPanel ru={lang==='ru'}/><DiagnosticsPanel ru={lang==='ru'} standalone/></section>}
        <section id="appearance">
          <h2>{tr('o_appearance')}</h2>
          <Setting label={tr('o_theme')} labelId="o-theme-label">
            <Radios<Theme> name="theme" labelledBy="o-theme-label" value={s.theme} onChange={v => set({ theme: v })} options={[['system', tr('o_theme_system')], ['light', tr('o_theme_light')], ['dark', tr('o_theme_dark')]]} />
          </Setting>
          <Setting label={tr('o_language')} for="o-lang">
            <select id="o-lang" class="field" value={s.lang} onChange={e => set({ lang: e.currentTarget.value as Settings['lang'] })}>
              <option value="auto">{tr('o_lang_auto')}</option>
              <option value="ru">Русский</option>
              <option value="en">English</option>
            </select>
          </Setting>
          <Setting label={tr('o_format')} labelId="o-format-label">
            <Radios name="format" labelledBy="o-format-label" value={s.format} onChange={v => set({ format: v })} options={FORMATS} />
          </Setting>
        </section>

        <section id="content">
          <h2>{tr('o_content')}</h2>
          <p class="muted">{tr('o_econ')}</p>
          {toggle('comments', 'o_comments', 'o_commentsHint')}
          {toggle('links', 'o_links', 'o_linksHint')}
          <Setting label={tr('o_images')} labelId="o-images-label" hint={tr('o_imagesHint')}>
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
        </section>

        <section id="files">
          <h2>{tr('o_files')}</h2>
          <Setting label={tr('o_template')} hint={tr('o_templateHint')} stack for="o-tpl">
            <input id="o-tpl" ref={tpl} class="field mono wide" type="text" value={s.filenameTemplate} onChange={e => set({ filenameTemplate: e.currentTarget.value })} />
            <div class="chips">
              {TOKENS.map(tok => (
                <button type="button" class="chip" onClick={() => addToken(tok)}>{tok}</button>
              ))}
            </div>
            <p class="preview"><span class="faint">{tr('o_preview')}: </span><span class="mono">{preview}</span></p>
          </Setting>
        </section>

        <section id="network">
          <h2>{tr('o_network')}</h2>
          {number('concurrency', 'o_concurrency', 'o_concurrencyHint', 1, 8)}
          {number('delayMs', 'o_delay', undefined, 0, 5000)}
        </section>

        <section id="ozon">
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
        </section>

        <section id="github">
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
        </section>

        <section id="data">
          <h2>{tr('o_data')}</h2>
          {toggle('history', 'o_history')}
          <div class="btn-row">
            <button class="btn sm" disabled={!hist.length} onClick={() => download('forum-article-saver-history.json', hist)}>{tr('o_exportHistory')}</button>
            <button class="btn sm" disabled={!hist.length} onClick={() => historyStore.clear()}>{tr('o_clearHistory')}</button>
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
        </section>

        <CachePanel lang={lang} enabled={!!s.forumCache} onChange={forumCache=>set({forumCache})}/>
        <RecoveryPanel ru={lang==='ru'}/>
        <section id="about">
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
              {SITE_ROWS.map(([n, h]) => (
                <div>{n} <span class="faint">· {h}</span></div>
              ))}
            </dd>
            <dt>{tr('o_source')}</dt>
            <dd><a class="link" href="https://github.com/Basil-AS/Dowloaders" target="_blank" rel="noreferrer">github.com/Basil-AS/Dowloaders</a></dd>
          </dl>
        </section>
      </div>
    </main>
  );
}
