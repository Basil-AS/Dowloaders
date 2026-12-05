/** Clipboard fallback used by the popup and Ozon export.
 * Async parsing may outlive user activation on Firefox Android, so callers
 * should display a retry button that invokes this directly from a tap.
 */
export async function copyTextToClipboard(text: string, doc: Document = document): Promise<void> {
  const nav = doc.defaultView?.navigator;
  if (typeof nav?.clipboard?.writeText === 'function') {
    try { await nav.clipboard.writeText(text); return; }
    catch { /* Older Firefox Android: try execCommand with a selected textarea. */ }
  }
  const input = doc.createElement('textarea');
  input.value = text;
  input.setAttribute('readonly', '');
  input.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;';
  (doc.body ?? doc.documentElement).append(input);
  const old = doc.activeElement as HTMLElement | null;
  try {
    input.focus();
    input.select();
    if (!doc.execCommand?.('copy')) throw new Error('Clipboard unavailable');
  } finally {
    input.remove();
    old?.focus();
  }
}
