import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { fallbackLink, parseTarget } from '../../sites/stores';
import { downloadPlay, playOrigins } from '../../stores/play';
import { downloadRustore, rustoreOrigins } from '../../stores/rustore';
import { downloadGallery, galleryOrigins } from '../../stores/gallery';
import { storeFetch } from '../../stores/transport';
import { useSettings } from '../../ui/hooks';
import { IconDownload } from '../../ui/icons';
import '../../ui/ui.css';
import './style.css';

const clients = {
  play: { origins: playOrigins, download: downloadPlay },
  rustore: { origins: rustoreOrigins, download: downloadRustore },
  gallery: { origins: galleryOrigins, download: downloadGallery },
};
const target = parseTarget(location.search);

function StorePage() {
  const ru = useSettings().lang === 'ru';
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [percent, setPercent] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{href:string; name:string} | null>(null);
  const active = useRef<AbortController | null>(null);
  const [access, setAccess] = useState<boolean>();
  useEffect(() => {
    if (!target) return;
    const { origins } = clients[target.store];
    const check = () => void browser.permissions.contains({ origins }).then(setAccess, () => setAccess(false));
    check();
    browser.permissions.onRemoved.addListener(check);
    return () => browser.permissions.onRemoved.removeListener(check);
  }, []);
  if (!target) return <p role="alert">{ru ? 'Откройте расширение на странице приложения.' : 'Open the extension on an app page.'}</p>;
  const {store, id, name} = target;
  const {origins, download} = clients[store];
  const format = store === 'gallery' ? 'APK' : 'APK / APKS';

  async function start() {
    if (active.current) return;
    const controller = active.current = new AbortController();
    const timeout = AbortSignal.timeout(900000);
    const signal = AbortSignal.any([controller.signal, timeout]);
    setPercent(undefined);
    setFailed(false);
    setBusy(true);
    setMessage(ru ? 'Запрашиваем доступ…' : 'Requesting access…');
    try {
      if (!access && !await browser.permissions.request({origins})) {
        setFailed(true);
        setMessage(ru ? 'Нет разрешения на доступ к серверам загрузки.' : 'Access to download servers was denied.');
        return;
      }
      setAccess(true);
      signal.throwIfAborted();
      const result = await download(id, {
        signal, fetch: storeFetch(origins, signal),
        transfer: (bytes, total) => setPercent(Math.floor(100 * bytes / total)),
        progress: text => setMessage(ru ? text : 'Preparing ' + format + '…'),
      });
      signal.throwIfAborted();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(result.blob);
      link.download = result.filename;
      setFile({ href: link.href, name: result.filename });
      link.click();
      setMessage((ru ? 'Файл готов' : 'File ready') + ' · ' + (result.blob.size / 1048576).toFixed(1) + (ru ? ' МиБ' : ' MiB'));
    } catch (error) {
      setFailed(!controller.signal.aborted);
      if (controller.signal.aborted) setMessage(ru ? 'Загрузка отменена' : 'Download cancelled');
      else if (timeout.aborted) setMessage(ru ? 'Время ожидания истекло.' : 'Download timed out.');
      else {
        const detail = error instanceof Error ? error.message : '';
        // Never show raw request URLs, signed query strings or upstream payloads.
        setMessage(ru && /^[А-Яа-яЁёA-Za-z0-9 .·,;()—–-]{1,160}$/u.test(detail) && /[а-я]/i.test(detail)
          ? detail : ru ? 'Не удалось получить файл. Проверьте доступ к магазину.' : 'Download failed. Check access or try the web downloader.');
      }
    } finally {
      active.current = null;
      setBusy(false);
    }
  }

  return <>
    <header><img src="/icons/32.png" width="22" height="22" alt="" />Forum &amp; Article Saver</header>
    <section>
      <div class="source">{name} <span>{format}</span></div>
      <h1 dir="ltr">{id}</h1>
      <p class="muted">{store === 'play'
        ? ru ? 'Профиль ARM64. Для доступа к Google Play используется анонимная сессия Aurora.' : 'ARM64 profile. Google Play access uses an anonymous Aurora session.'
        : ru ? 'Загрузка напрямую с серверов магазина.' : 'Download directly from the store.'}</p>
      {store !== 'gallery' && <p class="muted">{ru ? 'Если приложение состоит из нескольких APK, они сохранятся вместе в архиве APKS.' : 'Split APKs are saved together as an APKS archive.'}</p>}
      <div class="actions">
        {file ? <a class="btn primary" href={file.href} download={file.name}><IconDownload />{ru ? 'Сохранить ещё раз' : 'Save again'}</a>
          : busy ? <button class="btn" onClick={() => active.current?.abort()}>{ru ? 'Отменить' : 'Cancel'}</button>
          : <button class="btn primary" disabled={access === undefined} onClick={start}><IconDownload />{failed ? ru ? 'Повторить' : 'Retry' : ru ? 'Скачать' : 'Download'}</button>}
        {failed && <a target="_blank" rel="noopener noreferrer" href={fallbackLink(target)}>{ru ? 'Открыть веб-загрузчик ↗' : 'Open web downloader ↗'}</a>}
      </div>
      {busy && <progress aria-label={format} value={percent} max={100}/>}
      <div role="status" class={failed ? 'error' : ''}>{message}{busy && percent !== undefined && percent < 100 && ' · ' + percent + '%'}</div>
      {file && <div class="mono">{file.name}</div>}
    </section>
    <footer>{ru ? 'Оставьте вкладку открытой до завершения загрузки. Перед установкой проверьте подпись APK.' : 'Keep this tab open until the download finishes. Verify the APK signature before installing.'}</footer>
  </>;
}
render(<StorePage/>, document.getElementById('app')!);
