/** URL identity only; no DOM, network, or export imports. */
export const OZON_ORIGINS = ['https://ozon.ru/*', 'https://*.ozon.ru/*'];
export function isOzonUrl(value: string | URL | undefined): boolean {
  try { const u = new URL(String(value)); return u.protocol === 'https:' && (u.hostname === 'ozon.ru' || u.hostname.endsWith('.ozon.ru')); }
  catch { return false; }
}
export function ozonSku(value: string | URL | undefined): string | null {
  if (!isOzonUrl(value)) return null;
  return new URL(String(value)).pathname.match(/^\/product\/(?:[^/]+-)?(\d+)\/?$/)?.[1] ?? null;
}
