/**
 * Firefox Android has no reliable WebExtension downloads.download API and
 * synthetic anchor clicks can silently fail. Render a real, user-tappable
 * download link on the page holding the Blob URL. Never claim it was saved.
 */
const active = new WeakMap<Document, () => void>();

export function showMobileDownload(
  blob: Blob,
  filename: string,
  doc: Document = document,
  plainText?: string,
): void {
  active.get(doc)?.();
  const urlApi = doc.defaultView?.URL ?? URL;
  const href = urlApi.createObjectURL(blob);
  const host = doc.createElement('div');
  host.id = 'fas-mobile-download';
  host.setAttribute('role', 'region');
  host.setAttribute('aria-label', 'Готовый экспорт');
  const shadow = host.attachShadow({ mode: 'open' });
  const css = doc.createElement('style');
  css.textContent = [
    ':host{all:initial}',
    '.box{position:fixed;z-index:2147483647;left:8px;right:8px;bottom:max(8px,env(safe-area-inset-bottom));',
    'box-sizing:border-box;max-width:520px;margin:auto;padding:14px;background:#182124;color:#f4f8f8;',
    'border:1px solid #57676b;border-radius:14px;box-shadow:0 6px 26px #0007;',
    'font:15px/1.45 system-ui,-apple-system,sans-serif;overflow-wrap:anywhere}',
    '.title{font-weight:700;font-size:16px}.name{display:block;color:#a8babd;font-size:12px;margin:4px 0 12px;',
    'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:ltr}',
    '.actions{display:flex;flex-wrap:wrap;gap:8px}',
    'a,button{box-sizing:border-box;min-height:44px;border-radius:8px;border:1px solid #638680;',
    'padding:10px 12px;font:600 14px/1.3 system-ui,sans-serif;cursor:pointer;text-decoration:none}',
    'a{background:#53c9b9;color:#09221e}button{background:#253d3a;color:white}',
    'button.close{margin-left:auto;background:transparent;color:#dae6e5;border-color:#516360}',
    '.note{font-size:12px;color:#c5d3d5;margin:10px 0 0}',
    '@media(max-width:340px){.box{padding:10px}.actions{display:grid;grid-template-columns:1fr 1fr}.actions>*{text-align:center}}',
  ].join('');
  const panel = doc.createElement('div');
  panel.className = 'box';
  const heading = doc.createElement('div'); heading.className = 'title'; heading.textContent = 'Файл подготовлен';
  const name = doc.createElement('span'); name.className = 'name'; name.textContent = filename;
  const actions = doc.createElement('div'); actions.className = 'actions';
  const link = doc.createElement('a');
  link.href = href; link.download = filename;
  link.textContent = 'Скачать';
  link.setAttribute('aria-label', 'Скачать файл ' + filename);
  const note = doc.createElement('p'); note.className = 'note';
  note.textContent = 'Нажмите «Скачать». Если Firefox не сохранит файл, используйте «Поделиться».';
  link.addEventListener('click', () => {
    note.textContent = 'Запрос на скачивание отправлен браузеру. Если файла нет — попробуйте «Поделиться».';
  });
  actions.append(link);

  // Android native share sheet keeps the original filename and offers "Files".
  // Only expose it when the browser confirms that this File is shareable.
  const share = doc.defaultView?.navigator as Navigator | undefined;
  let shareFile: File | undefined;
  try {
    if (typeof File !== 'undefined') {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (typeof share?.share === 'function' && typeof share.canShare === 'function' &&
          share.canShare({ files: [file] })) shareFile = file;
    }
  } catch { /* Older Android builds may throw on canShare; keep the link. */ }
  if (shareFile) {
    const button = doc.createElement('button');
    button.type = 'button'; button.textContent = 'Поделиться';
    button.addEventListener('click', () => {
      void share!.share({ files: [shareFile!] }).catch(() => {
        note.textContent = 'Не удалось поделиться файлом. Используйте «Скачать».';
      });
    });
    actions.append(button);
  }

  if (plainText && plainText.length <= 2_000_000) {
    const button = doc.createElement('button');
    button.type = 'button'; button.textContent = 'Копировать';
    button.addEventListener('click', () => {
      if (typeof share?.clipboard?.writeText === 'function') {
        void share.clipboard.writeText(plainText).then(() => {
          note.textContent = 'Текст скопирован.';
        }, () => {
          note.textContent = 'Копирование недоступно. Нажмите «Скачать».';
        });
      } else {
        const input = doc.createElement('textarea');
        input.value = plainText;
        input.style.cssText = 'position:fixed;top:0;left:-10000px;opacity:0';
        doc.body.append(input); input.select();
        const ok = doc.execCommand?.('copy') ?? false;
        input.remove();
        note.textContent = ok ? 'Текст скопирован.' : 'Копирование недоступно. Нажмите «Скачать».';
      }
    });
    actions.append(button);
  }

  const close = doc.createElement('button'); close.type = 'button';
  close.className = 'close'; close.textContent = '×';
  close.setAttribute('aria-label', 'Закрыть готовый экспорт');
  actions.append(close);
  panel.append(heading, name, actions, note); shadow.append(css, panel);
  (doc.body ?? doc.documentElement).append(host);

  const cleanup = () => {
    host.remove();
    urlApi.revokeObjectURL(href);
    doc.defaultView?.removeEventListener('pagehide', cleanup);
    if (active.get(doc) === cleanup) active.delete(doc);
  };
  active.set(doc, cleanup);
  close.addEventListener('click', cleanup);
  doc.defaultView?.addEventListener('pagehide', cleanup, { once: true });
}
