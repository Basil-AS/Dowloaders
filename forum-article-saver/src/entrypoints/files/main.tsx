import '../../ui/ui.css';
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { deletePrepared, listPrepared, readPrepared } from '../../core/export-inbox';
import type { ExportMeta } from '../../core/export-inbox-model';
import { ConfirmProvider, useConfirmDialog } from '../../ui/ConfirmDialog';
import { useSettings } from '../../ui/hooks';
import { copyTextToClipboard } from '../../core/clipboard';
import { androidRuntime } from '../../core/platform-runtime';
import type { Lang } from '../../core/types';

function FileRow({ meta, lang, remove }: { meta: ExportMeta; lang: Lang; remove: () => void }) {
  const ru = lang === 'ru';
  const [href, setHref] = useState('');
  const [shareFile, setShareFile] = useState<File | null>(null);
  const [plain, setPlain] = useState<string | null>(null);
  const [notice, setNotice] = useState<'unavailable' | 'download' | 'shareError' | 'copied' | 'copyError' | null>(null);
  const messages = ru ? {
    unavailable: 'Не удалось открыть файл', download: 'Запрос передан браузеру', shareError: 'Не удалось поделиться',
    copied: 'Скопировано', copyError: 'Не удалось скопировать',
  } : {
    unavailable: 'File unavailable', download: 'Download requested', shareError: 'Share unavailable',
    copied: 'Copied', copyError: 'Copy unavailable',
  };

  useEffect(() => {
    let live = true;
    let url = '';
    void readPrepared(meta.id).then(file => {
      if (!live) return;
      if (!file) { setNotice('unavailable'); return; }
      url = URL.createObjectURL(file.blob);
      setHref(url);
      // Mobile clipboard APIs need the text ready when the user taps Copy.
      if (file.copyable) void file.blob.text().then(text => { if (live) setPlain(text); }, () => {
        if (live) setNotice('copyError');
      });
      try {
        const candidate = new File([file.blob], file.filename, { type: file.mime });
        if (navigator.canShare?.({ files: [candidate] })) setShareFile(candidate);
      } catch { /* File sharing depends on the platform. */ }
    }).catch(() => { if (live) setNotice('unavailable'); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [meta.id]);

  const unit = meta.size < 1_000 ? 'byte' : meta.size < 1_000_000 ? 'kilobyte' : 'megabyte';
  const divisor = unit === 'byte' ? 1 : unit === 'kilobyte' ? 1_000 : 1_000_000;
  const size = new Intl.NumberFormat(lang, { style: 'unit', unit, maximumFractionDigits: 1 }).format(meta.size / divisor);
  return <article class="prepared-item" aria-labelledby={meta.id}>
    <h2 id={meta.id}>{meta.filename}</h2>
    <p class="muted small"><time dateTime={new Date(meta.at).toISOString()}>{new Date(meta.at).toLocaleString(lang)}</time> · {size}</p>
    <div class="actions">
      {href && <a class="btn primary" href={href} download={meta.filename} onClick={() => setNotice('download')}>{ru ? 'Скачать' : 'Download'}</a>}
      {shareFile && <button class="btn" onClick={() => void navigator.share({ files: [shareFile] }).catch(error => {
        if (error?.name !== 'AbortError') setNotice('shareError');
      })}>{ru ? 'Поделиться' : 'Share'}</button>}
      {plain !== null && <button class="btn" onClick={() => void copyTextToClipboard(plain).then(() => setNotice('copied'), () => setNotice('copyError'))}>{ru ? 'Копировать' : 'Copy'}</button>}
      <button class="btn danger" onClick={remove}>{ru ? 'Удалить' : 'Delete'}</button>
    </div>
    <div role="status">{notice && <p class="muted small">{messages[notice]}</p>}</div>
  </article>;
}

function App() {
  const { s, lang } = useSettings();
  const ru = lang === 'ru';
  const title = ru ? 'Готовые файлы' : 'Prepared files';
  const ask = useConfirmDialog();
  const [rows, setRows] = useState<ExportMeta[] | null>(null);
  const [error, setError] = useState<'storage' | 'delete' | null>(null);
  const request = useRef(0);
  const refresh = () => {
    const id = ++request.current;
    void listPrepared().then(items => {
      if (id === request.current) { setRows(items); setError(null); }
    }, () => { if (id === request.current) setError('storage'); });
  };

  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    return () => { request.current++; window.removeEventListener('focus', refresh); };
  }, []);
  useEffect(() => { document.title = title + ' · Forum & Article Saver'; }, [title]);

  if(!s)return null;
  return <main class="prepared-files">
    <header><h1>{title}</h1><button class="btn" onClick={refresh}>{ru ? 'Обновить' : 'Refresh'}</button></header>
    <p class="muted">{ru ? 'Файлы хранятся локально до удаления.' : 'Files stay on this device until deleted.'}</p>
    {error && <p role="alert">{error === 'storage' ? (ru ? 'Хранилище недоступно' : 'Storage unavailable') : (ru ? 'Не удалось удалить' : 'Delete failed')}</p>}
    <div role="status">{rows === null && !error ? (ru ? 'Загрузка…' : 'Loading…') : rows?.length === 0 ? (ru ? 'Нет готовых файлов' : 'No prepared files') : null}</div>
    {rows && rows.length > 0 && <div class="prepared-list">{rows.map(meta => <FileRow key={meta.id} meta={meta} lang={lang}
      remove={() => ask(ru ? `Удалить файл «${meta.filename}» с этого устройства?` : `Delete “${meta.filename}” from this device?`,
        () => void deletePrepared(meta.id).then(refresh, () => setError('delete')))} />)}</div>}
    <footer><a class="link" href={browser.runtime.getURL('/options.html') + '#monitor'}>{ru ? 'Мониторинг цен' : 'Price watch'}</a></footer>
  </main>;
}

void androidRuntime().then(mobile => { if (mobile) document.documentElement.dataset.mobile = 'true'; });
render(<ConfirmProvider><App /></ConfirmProvider>, document.getElementById('app')!);
