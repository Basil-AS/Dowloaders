import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { copyTextToClipboard } from '../core/clipboard';
import { deliverExport, openPreparedFiles } from '../core/export-delivery';
import { INBOX_MAX_FILE } from '../core/export-inbox-model';
import { isBrowserStore } from '../sites/browser-stores';
import { fallbackLink, storeFormat, type detectStore } from '../sites/stores';
import {
  copyStoreErrorLog,
  downloadStorePackage,
  formatStoreDownloadError,
  reportStoreDiagnostic,
  STORE_CLIENTS,
  storeDiagnosticSite,
  type ReadyStoreFile,
} from '../stores/store-clients';
import { IconDownload } from './icons';

type Props = {
  target: NonNullable<ReturnType<typeof detectStore>>;
  ru: boolean;
  mobile?: boolean;
  onOpen?: (query: string) => Promise<unknown>;
};

export function StorePanel({ target, ru, mobile = false, onOpen }: Props) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [percent, setPercent] = useState<number>();
  const [file, setFile] = useState<ReadyStoreFile | null>(null);
  const [copiedSha, setCopiedSha] = useState(false);
  const [copiedLog, setCopiedLog] = useState(false);
  const [inboxReady, setInboxReady] = useState(false);

  const active = useRef<AbortController | null>(null);
  const blobUrl = useRef<string | null>(null);
  const shaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    active.current?.abort();
    if (shaTimer.current) clearTimeout(shaTimer.current);
    if (logTimer.current) clearTimeout(logTimer.current);
    if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
  }, []);

  const format = storeFormat(target.store);
  const extension = isBrowserStore(target.store);

  function triggerDesktopSave(href: string, filename: string) {
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
  }

  async function start() {
    if (active.current) return;
    const controller = (active.current = new AbortController());
    const timeout = AbortSignal.timeout(900000);
    const signal = AbortSignal.any([controller.signal, timeout]);
    const { origins } = STORE_CLIENTS[target.store];

    setPercent(undefined);
    setFailed(false);
    setCopiedLog(false);
    setBusy(true);
    setInboxReady(false);
    setMessage(ru ? 'Запрашиваем доступ…' : 'Requesting access…');

    try {
      const hasPermApi = typeof browser !== 'undefined' && !!browser.permissions?.request;
      if (hasPermApi) {
        const already = await browser.permissions.contains({ origins }).catch(() => false);
        if (!already && !(await browser.permissions.request({ origins }))) {
          reportStoreDiagnostic({
            site: storeDiagnosticSite(target.store),
            stage: 'control',
            code: 'PERMISSION',
            command: 'download',
            item: target.id,
          });
          setFailed(true);
          setMessage(
            ru
              ? 'Нет разрешения на доступ к серверам загрузки.'
              : 'Access to download servers was denied.',
          );
          return;
        }
      }
      signal.throwIfAborted();
      const result = await downloadStorePackage(target.store, target.id, {
        signal,
        ru,
        onProgress: setMessage,
        onPercent: setPercent,
      });
      signal.throwIfAborted();

      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
      const href = (blobUrl.current = URL.createObjectURL(result.blob));
      setFile({
        href,
        name: result.filename,
        size: result.blob.size,
        version: result.version,
        sha256: result.sha256,
        hashMatched: result.hashMatched,
        identitySignatureVerified: result.identitySignatureVerified,
        apk: result.apk,
      });

      if (mobile && result.blob.size <= INBOX_MAX_FILE) {
        const delivered = await deliverExport(result.blob, result.filename, 'txt', true).catch(() => null);
        if (delivered?.inboxId) {
          setInboxReady(true);
        } else {
          triggerDesktopSave(href, result.filename);
        }
      } else {
        // Blob uses a neutral binary MIME and a real download link. Never
        // navigate to remote CRX/XPI URLs or invoke extension installation.
        triggerDesktopSave(href, result.filename);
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

  async function openInTab() {
    if (!onOpen) return;
    if (active.current) active.current.abort();
    try {
      // Only pass normalized identifiers. Never forward a tab URL or its query.
      await onOpen(
        new URLSearchParams({ store: target.store, id: target.id, autostart: '1' }).toString(),
      );
    } catch {
      setFailed(true);
      setMessage(ru ? 'Не удалось открыть вкладку загрузки.' : 'Could not open the download tab.');
    }
  }

  const identityLabel = extension
    ? ru
      ? 'Расширение'
      : 'Extension'
    : target.store === 'gallery' && !target.id.includes('.')
      ? 'AppGallery ID'
      : ru
        ? 'Имя пакета'
        : 'Package name';

  const hintText = extension
    ? ru
      ? 'Исходный пакет магазина, без установки.'
      : 'Original store package, without installation.'
    : target.store === 'play'
      ? ru
        ? 'Профиль ARM64 · API google-play-downloader.'
        : 'ARM64 profile · google-play-downloader API.'
      : ru
        ? 'Прямая загрузка с серверов магазина.'
        : 'Direct download from store servers.';

  return (
    <section class="store-panel" aria-label={target.name}>
      <div class="store-identity">
        <span class="muted small">{identityLabel}</span>
        <bdi class="mono">{target.id}</bdi>
        <span class="faint small">{hintText}</span>
      </div>

      <div class="store-actions">
        {busy ? (
          <>
            <button
              key="stop"
              type="button"
              class="btn stop-export-btn"
              onClick={() => active.current?.abort()}
            >
              <svg class="i" viewBox="0 0 16 16" aria-hidden="true">
                <rect x="3.5" y="3.5" width="9" height="9" rx="1.6" fill="currentColor" />
              </svg>
              {ru ? 'Стоп' : 'Stop'}
            </button>
            {onOpen && (
              <button
                key="popout"
                type="button"
                class="btn store-popout-btn"
                onClick={() => void openInTab()}
              >
                {ru ? 'В отдельной вкладке ↗' : 'In separate tab ↗'}
              </button>
            )}
          </>
        ) : file ? (
          <>
            <a key="ready" class="btn primary" href={file.href} download={file.name}>
              <IconDownload />
              {ru ? 'Сохранить ещё раз' : 'Save again'}
            </a>
            {inboxReady && (
              <button type="button" class="btn" onClick={() => void openPreparedFiles()}>
                {ru ? 'Готовые файлы' : 'Prepared files'}
              </button>
            )}
          </>
        ) : (
          <button key="start" type="button" class="btn primary" onClick={() => void start()}>
            <IconDownload />
            {failed ? (ru ? 'Повторить' : 'Retry') : `${ru ? 'Скачать' : 'Download'} ${format}`}
          </button>
        )}
      </div>

      {busy && (
        <div
          class={'progress' + (percent === undefined ? ' is-indeterminate' : '')}
          role="progressbar"
          aria-label={format}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <i style={percent !== undefined ? { width: `${percent}%` } : undefined} />
        </div>
      )}

      {message && (
        <p
          role={failed ? 'alert' : 'status'}
          class={'store-status' + (failed ? ' error' : file ? ' ok' : '')}
        >
          {message}
          {busy && percent !== undefined && percent < 100 ? ` · ${percent}%` : ''}
        </p>
      )}

      {failed && (
        <div class="store-fallback-row">
          <a
            class="link small store-fallback-link"
            target="_blank"
            rel="noopener noreferrer"
            href={fallbackLink(target)}
          >
            {extension
              ? ru
                ? 'Страница расширения ↗'
                : 'Extension listing ↗'
              : ru
                ? 'Открыть веб-загрузчик ↗'
                : 'Open web downloader ↗'}
          </a>
          <button
            type="button"
            class="link small store-copy-log-btn"
            onClick={() => {
              void copyStoreErrorLog(target.store, target.id, message, ru).then(ok => {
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
              if (typeof browser !== 'undefined' && typeof browser.tabs?.create === 'function') {
                void browser.tabs.create({ url: browser.runtime.getURL('/options.html') + '#diagnostics' }).catch(() => {});
              }
            }}
          >
            {ru ? 'Журнал ↗' : 'Logs ↗'}
          </button>
          {onOpen && (
            <button
              type="button"
              class="link small store-popout-link"
              onClick={() => void openInTab()}
            >
              {ru ? 'В отдельной вкладке ↗' : 'In separate tab ↗'}
            </button>
          )}
        </div>
      )}

      {file && (
        <dl class="file-details store-file-details">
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

      {!busy && (target.store === 'play' || (onOpen && !failed)) && (
        <div class="store-links">
          {target.store === 'play' && (
            <a
              class="small store-play-link"
              target="_blank"
              rel="noopener noreferrer"
              href={'https://play.google.com/store/apps/details?id=' + encodeURIComponent(target.id)}
            >
              {ru ? 'Установить на устройство через Google Play' : 'Install on a device via Google Play'}
            </a>
          )}
          {onOpen && !failed && (
            <button
              type="button"
              class="link small store-popout-link"
              onClick={() => void openInTab()}
            >
              {ru ? 'В отдельной вкладке ↗' : 'In separate tab ↗'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
