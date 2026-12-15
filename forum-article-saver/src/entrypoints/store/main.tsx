import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { fallbackLink, parseTarget,storeFormat,detectStore } from '../../sites/stores';
import {isBrowserStore} from '../../sites/browser-stores';
import {chromeOrigins,firefoxOrigins,edgeOrigins,downloadChrome,downloadFirefox,downloadEdge,browserPackageFetch} from '../../stores/browser-packages';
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
  chrome:{origins:chromeOrigins,download:downloadChrome},
  firefox:{origins:firefoxOrigins,download:downloadFirefox},
  edge:{origins:edgeOrigins,download:downloadEdge},
};
const target = parseTarget(location.search);

function StorePage() {
  const ru = useSettings().lang === 'ru';
  const [message, setMessage] = useState('');
  const [listing,setListing]=useState('');
  const [failed, setFailed] = useState(false);
  const [percent, setPercent] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{href:string; name:string;version?:string;sha256?:string;hashMatched?:boolean} | null>(null);
  const blobUrl=useRef<string|null>(null);
  useEffect(()=>()=>{active.current?.abort();if(blobUrl.current)URL.revokeObjectURL(blobUrl.current);},[]);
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
  if(!target)return <>
    <header><img src="/icons/32.png" width="18" height="18" alt=""/>Dowloaders<span class="muted">{ru?'Загрузки':'Downloads'}</span></header>
    <section><h1>{ru?'Скачать пакет':'Download package'}</h1>
      <p class="muted">{ru?'Вставьте ссылку на приложение или расширение из поддерживаемого магазина.':'Paste an app or extension listing from a supported store.'}</p>
      <form class="listing-form" onSubmit={event=>{
        event.preventDefault();
        const value=detectStore(listing.trim());
        if(!value){setMessage(ru?'Этот адрес не поддерживается.':'Unsupported listing URL.');return;}
        location.search=new URLSearchParams({store:value.store,id:value.id}).toString();
      }}>
        <label for="listing-url">{ru?'Ссылка магазина':'Store URL'}</label>
        <input id="listing-url" type="url" required class="field" value={listing} onInput={event=>{setListing(event.currentTarget.value);setMessage('');}}/>
        <button class="btn primary" type="submit">{ru?'Продолжить':'Continue'}</button>
      </form><p role="status">{message}</p>
    </section><footer>Chrome Web Store · Firefox Add-ons · Edge Add-ons · Google Play · RuStore · AppGallery</footer>
  </>;
  const {store, id, name} = target;
  const {origins, download} = clients[store];
  const format=storeFormat(store),extension=isBrowserStore(store);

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
        signal, fetch: isBrowserStore(store)?browserPackageFetch(store,signal):storeFetch(origins, signal),
        transfer: (bytes, total) => setPercent(Math.floor(100 * bytes / total)),
        progress: text => setMessage(ru ? text : 'Preparing ' + format + '…'),
      });
      signal.throwIfAborted();
      const link = document.createElement('a');
      if(blobUrl.current)URL.revokeObjectURL(blobUrl.current);
      link.href = blobUrl.current=URL.createObjectURL(result.blob);
      link.download = result.filename;
      setFile({ href: link.href, name: result.filename,version:result.version,sha256:result.sha256,hashMatched:result.hashMatched });
      // Browser packages use a neutral MIME and a real save link. Never
      // navigate to a CRX/XPI URL or invoke the installation workflow.
      if(!extension){document.body.append(link);link.click();link.remove();}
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
    <header><img src="/icons/32.png" width="18" height="18" alt="" />Dowloaders<span class="muted">{ru?'Загрузки':'Downloads'}</span></header>
    <section>
      <div class="source">{name} <span>{format}</span></div>
      <h1 dir="ltr">{id}</h1>
      <p class="muted">{extension?(ru?'Исходный файл расширения. Установка не выполняется.':'Original extension package. No installation.'):store === 'play'
        ? ru ? 'Профиль ARM64. Для доступа к Google Play используется анонимная сессия Aurora.' : 'ARM64 profile. Google Play access uses an anonymous Aurora session.'
        : ru ? 'Загрузка напрямую с серверов магазина.' : 'Download directly from the store.'}</p>
      {!extension&&store !== 'gallery' && <p class="muted">{ru ? 'Если приложение состоит из нескольких APK, они сохранятся вместе в архиве APKS.' : 'Split APKs are saved together as an APKS archive.'}</p>}
      <div class="actions">
        {file ? <a class="btn primary" href={file.href} download={file.name}><IconDownload />{extension?(ru?'Сохранить '+format:'Save '+format):ru ? 'Сохранить ещё раз' : 'Save again'}</a>
          : busy ? <button class="btn" onClick={() => active.current?.abort()}>{ru ? 'Отменить' : 'Cancel'}</button>
          : <button class="btn primary" disabled={access === undefined} onClick={start}><IconDownload />{failed ? ru ? 'Повторить' : 'Retry' : ru ? 'Скачать' : 'Download'}</button>}
        {failed && <a target="_blank" rel="noopener noreferrer" href={fallbackLink(target)}>{extension?(ru?'Страница расширения':'Extension listing'):ru ? 'Открыть веб-загрузчик ↗' : 'Open web downloader ↗'}</a>}
      </div>
      {busy && <progress aria-label={format} value={percent} max={100}/>}
      <div role="status" class={failed ? 'error' : ''}>{message}{busy && percent !== undefined && percent < 100 && ' · ' + percent + '%'}</div>
      {file&&<dl class="file-details"><dt>{ru?'Файл':'File'}</dt><dd class="mono">{file.name}</dd>{file.version&&<><dt>{ru?'Версия':'Version'}</dt><dd>{file.version}</dd></>}{file.sha256&&<><dt>SHA-256</dt><dd class="mono">{file.sha256}</dd><dt>{ru?'Целостность':'Integrity'}</dt><dd>{file.hashMatched?(ru?'Хеш совпадает с магазином':'Matches store hash'):(ru?'Хеш рассчитан локально':'Locally computed hash')}</dd></>}</dl>}
    </section>
    <footer>{extension?(ru?'Проверена структура файла; криптографическая подпись издателя отдельно не проверяется.':'Package framing checked; publisher signature is not independently verified.'):ru ? 'Оставьте вкладку открытой до завершения загрузки. Перед установкой проверьте подпись APK.' : 'Keep this tab open until the download finishes. Verify the APK signature before installing.'}</footer>
  </>;
}
render(<StorePage/>, document.getElementById('app')!);
