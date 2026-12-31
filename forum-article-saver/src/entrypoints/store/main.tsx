import { render } from 'preact';
import { getManifestVersionName } from '../../core/build-metadata';
import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { copyTextToClipboard } from '../../core/clipboard';
import { fallbackLink, parseTarget, storeFormat } from '../../sites/stores';
import { AppHeader } from '../../ui/AppHeader';
import { StoreUrlForm } from '../../ui/StoreUrlForm';
import { androidRuntime } from '../../core/platform-runtime';
import { isBrowserStore } from '../../sites/browser-stores';
import {
  copyStoreErrorLog,
  downloadStorePackage,
  formatStoreDownloadError,
  reportStoreDiagnostic,
  STORE_CLIENTS,
  storeDiagnosticSite,
  type ReadyStoreFile,
} from '../../stores/store-clients';
import { useSettings } from '../../ui/hooks';
import { IconDownload } from '../../ui/icons';
import '../../ui/ui.css';
import './style.css';

const target = parseTarget(location.search);
const autostart = new URLSearchParams(location.search).get('autostart') === '1';

function StorePage() {
  const { s, lang, patch } = useSettings();
  const ru = lang === 'ru';
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [percent, setPercent] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<ReadyStoreFile | null>(null);
  const [copiedSha, setCopiedSha] = useState(false);
  const [copiedLog, setCopiedLog] = useState(false);
  const blobUrl = useRef<string | null>(null);
  const shaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = useRef<AbortController | null>(null);
  const didAutostart = useRef(false);
  const [access, setAccess] = useState<boolean>();

  useEffect(() => () => {
    active.current?.abort();
    if (shaTimer.current) clearTimeout(shaTimer.current);
    if (logTimer.current) clearTimeout(logTimer.current);
    if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
  }, []);

  useEffect(() => {
    if (!target) return;
    const { origins } = STORE_CLIENTS[target.store];
    let live = true;
    let revision = 0;
    const check = () => {
      const ticket = ++revision;
      void browser.permissions.contains({ origins }).then(
        value => {
          if (live && ticket === revision) setAccess(value);
        },
        () => {
          if (live && ticket === revision) setAccess(false);
        },
      );
    };
    check();
    browser.permissions.onAdded.addListener(check);
    browser.permissions.onRemoved.addListener(check);
    return () => {
      live = false;
      ++revision;
      browser.permissions.onAdded.removeListener(check);
      browser.permissions.onRemoved.removeListener(check);
    };
  }, []);

  useEffect(() => {
    document.title = (ru ? 'Загрузки' : 'Downloads') + ' · Dowloaders';
  }, [ru]);

  async function start() {
    if (!target || active.current) return;
    const { store, id } = target;
    const { origins } = STORE_CLIENTS[store];
    const extension = isBrowserStore(store);
    const controller = (active.current = new AbortController());
    const timeout = AbortSignal.timeout(900000);
    const signal = AbortSignal.any([controller.signal, timeout]);
    setPercent(undefined);
    setFailed(false);
    setCopiedLog(false);
    setBusy(true);
    setMessage(ru ? 'Запрашиваем доступ…' : 'Requesting access…');
    try {
      if (!access && !(await browser.permissions.request({ origins }))) {
        reportStoreDiagnostic({
          site: storeDiagnosticSite(store),
          stage: 'control',
          code: 'PERMISSION',
          command: 'download',
          item: id,
        });
        setFailed(true);
        setMessage(
          ru
            ? 'Нет разрешения на доступ к серверам загрузки.'
            : 'Access to download servers was denied.',
        );
        return;
      }
      setAccess(true);
      signal.throwIfAborted();
      const result = await downloadStorePackage(store, id, {
        signal,
        ru,
        onProgress: setMessage,
        onPercent: setPercent,
      });
      signal.throwIfAborted();
      const link = document.createElement('a');
      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
      link.href = blobUrl.current = URL.createObjectURL(result.blob);
      link.download = result.filename;
      setFile({
        href: link.href,
        name: result.filename,
        size: result.blob.size,
        version: result.version,
        sha256: result.sha256,
        hashMatched: result.hashMatched,
        identitySignatureVerified: result.identitySignatureVerified,
        apk: result.apk,
      });
      // Browser packages use a neutral MIME and a real save link. Never
      // navigate to a CRX/XPI URL or invoke the installation workflow.
      if (!extension) {
        document.body.append(link);
        link.click();
        link.remove();
      }
      setMessage(
        (ru ? 'Файл готов' : 'File ready') +
          ' · ' +
          (result.blob.size / 1048576).toFixed(1) +
          (ru ? ' МиБ' : ' MiB'),
      );
    } catch (error) {
      setFailed(!controller.signal.aborted);
      setMessage(formatStoreDownloadError(error, ru, controller.signal.aborted, timeout.aborted));
    } finally {
      active.current = null;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (s && target && autostart && access === true && !didAutostart.current) {
      didAutostart.current = true;
      void start();
    }
  }, [s, access]);

  if (!s) return null;
  const header = (
    <AppHeader
      variant="utility"
      lang={lang}
      theme={s.theme}
      onTheme={theme => patch({ theme })}
      version={browser.runtime.getManifest().version}
      versionName={getManifestVersionName(browser.runtime.getManifest())}
      sectionLabel={ru ? 'Загрузки' : 'Downloads'}
      links={[
        {
          label: ru ? 'Рабочая область' : 'Workspace',
          href: browser.runtime.getURL('/options.html') + '#downloads',
        },
        { label: ru ? 'Готовые файлы' : 'Prepared files', href: browser.runtime.getURL('/files.html') },
        ...(target
          ? [{ label: ru ? 'Новая ссылка' : 'New link', href: browser.runtime.getURL('/store.html') }]
          : []),
      ]}
    />
  );

  if (!target) {
    return (
      <>
        {header}
        <section>
          <h1>{ru ? 'Скачать пакет' : 'Download package'}</h1>
          <p class="muted">
            {ru
              ? 'Вставьте ссылку на приложение или расширение из поддерживаемого магазина.'
              : 'Paste an app or extension listing from a supported store.'}
          </p>
          <StoreUrlForm
            lang={lang}
            onTarget={value => {
              location.search = new URLSearchParams({ store: value.store, id: value.id }).toString();
            }}
          />
        </section>
        <footer>
          Chrome Web Store · Firefox Add-ons · Edge Add-ons · Google Play · RuStore · AppGallery
        </footer>
      </>
    );
  }

  const { store, id, name } = target;
  const format = storeFormat(store);
  const extension = isBrowserStore(store);

  return (
    <>
      {header}
      <section>
        <div class="source">
          {name}{' '}
          <span>
            {format}
            {store === 'edge' ? (ru ? ' · экспериментально' : ' · experimental') : ''}
          </span>
        </div>
        <h1 dir="ltr">{id}</h1>
        <p class="muted">
          {extension
            ? ru
              ? 'Исходный файл расширения. Установка не выполняется.'
              : 'Original extension package. No installation.'
            : store === 'play'
              ? ru
                ? 'Профиль ARM64. Загрузка идёт через API сервера google-play-downloader.'
                : 'ARM64 profile. Downloads use the google-play-downloader API.'
              : ru
                ? 'Загрузка напрямую с серверов магазина.'
                : 'Download directly from the store.'}
        </p>
        {!extension && store !== 'gallery' && (
          <p class="muted">
            {ru
              ? 'Если приложение состоит из нескольких APK, они сохранятся вместе в архиве APKS.'
              : 'Split APKs are saved together as an APKS archive.'}
          </p>
        )}
        <div class="actions">
          {file ? (
            <a class="btn primary" href={file.href} download={file.name}>
              <IconDownload />
              {extension
                ? ru
                  ? 'Сохранить ' + format
                  : 'Save ' + format
                : ru
                  ? 'Сохранить ещё раз'
                  : 'Save again'}
            </a>
          ) : busy ? (
            <button key="stop" class="btn stop-export-btn" onClick={() => active.current?.abort()}>
              {ru ? 'Отменить' : 'Cancel'}
            </button>
          ) : (
            <button key="start" class="btn primary" disabled={access === undefined} onClick={start}>
              <IconDownload />
              {failed ? (ru ? 'Повторить' : 'Retry') : ru ? 'Скачать' : 'Download'}
            </button>
          )}
          {failed && (
            <>
              <a target="_blank" rel="noopener noreferrer" href={fallbackLink(target)}>
                {extension
                  ? ru
                    ? 'Страница расширения'
                    : 'Extension listing'
                  : ru
                    ? 'Открыть веб-загрузчик ↗'
                    : 'Open web downloader ↗'}
              </a>
              <button
                type="button"
                class="link small store-copy-log-btn"
                onClick={() => {
                  void copyStoreErrorLog(store, id, message, ru).then(ok => {
                    if (!ok) return;
                    setCopiedLog(true);
                    if (logTimer.current) clearTimeout(logTimer.current);
                    logTimer.current = setTimeout(() => setCopiedLog(false), 2000);
                  });
                }}
              >
                {copiedLog ? (ru ? '✓ Лог скопирован' : '✓ Log copied') : ru ? 'Копировать лог' : 'Copy log'}
              </button>
              <button
                type="button"
                class="link small store-open-log-btn"
                onClick={() => {
                  void browser.tabs.create({ url: browser.runtime.getURL('/options.html') + '#diagnostics' }).catch(() => {});
                }}
              >
                {ru ? 'Журнал ↗' : 'Logs ↗'}
              </button>
            </>
          )}
        </div>
        {busy && <progress aria-label={format} value={percent} max={100} />}
        <div role="status" class={failed ? 'error' : ''}>
          {message}
          {busy && percent !== undefined && percent < 100 && ' · ' + percent + '%'}
        </div>
        {file && (
          <dl class="file-details">
            <dt>{ru ? 'Файл' : 'File'}</dt>
            <dd class="mono">{file.name}</dd>
            {file.apk && (
              <>
                <dt>{ru ? 'Пакет' : 'Package'}</dt>
                <dd class="mono">{file.apk.packageName}</dd>
                <dt>versionCode</dt>
                <dd>{file.apk.versionCode}</dd>
                <dt>{ru ? 'Частей APK' : 'APK parts'}</dt>
                <dd>{file.apk.parts}</dd>
                <dt>{ru ? 'Идентификатор' : 'Identity'}</dt>
                <dd>{ru ? 'Имя пакета и версия проверены' : 'Package name and version verified'}</dd>
              </>
            )}
            {file.version && (
              <>
                <dt>{ru ? 'Версия' : 'Version'}</dt>
                <dd>{file.version}</dd>
              </>
            )}
            {file.sha256 && (
              <>
                <dt>SHA-256</dt>
                <dd class="mono store-sha-row">
                  <span>{file.sha256}</span>
                  <button
                    type="button"
                    class="link small"
                    onClick={() => {
                      void copyTextToClipboard(file.sha256!).then(() => {
                        setCopiedSha(true);
                        if (shaTimer.current) clearTimeout(shaTimer.current);
                        shaTimer.current = setTimeout(() => setCopiedSha(false), 2000);
                      });
                    }}
                  >
                    {copiedSha ? '✓' : ru ? 'Копировать' : 'Copy'}
                  </button>
                </dd>
                <dt>{ru ? 'Целостность' : 'Integrity'}</dt>
                <dd>
                  {file.hashMatched
                    ? ru
                      ? 'Хеш совпадает с магазином'
                      : 'Matches store hash'
                    : ru
                      ? 'Хеш рассчитан локально'
                      : 'Locally computed hash'}
                </dd>
              </>
            )}
            {file.identitySignatureVerified && (
              <>
                <dt>{ru ? 'Подпись' : 'Signature'}</dt>
                <dd>
                  {ru
                    ? 'Подписи CRX3 и ID ключа расширения проверены'
                    : 'CRX3 signatures and extension key ID verified'}
                </dd>
              </>
            )}
          </dl>
        )}
      </section>
      <footer>
        {extension
          ? ru
            ? 'Для CRX проверяются подписи и ID расширения; доверие к ключу магазина отдельно не подтверждается. Для XPI проверяются структура и хеш, не подпись.'
            : 'CRX signatures and extension ID are checked; store-key trust is not independently established. XPI framing and hash are checked, not its signature.'
          : ru
            ? 'Оставьте вкладку открытой до завершения загрузки. Перед установкой проверьте подпись APK.'
            : 'Keep this tab open until the download finishes. Verify the APK signature before installing.'}
      </footer>
    </>
  );
}
void androidRuntime().then(mobile => {
  if (mobile) document.documentElement.dataset.mobile = 'true';
});
render(<StorePage />, document.getElementById('app')!);
