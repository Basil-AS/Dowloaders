/** Browser action badges have very little room: cap counts and percentages. */
export function badgeCount(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return n > 9999 ? '9999+' : String(Math.max(0, Math.floor(n)));
}

export function badgeProgress(done: number, total: number): string {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return '…';
  return Math.min(100, Math.max(0, Math.floor((done / total) * 100))) + '%';
}

export function isOzonPage(url?: string): boolean {
  try {
    const u = new URL(url ?? '');
    const host = u.hostname.toLowerCase();
    return (u.protocol === 'https:' || u.protocol === 'http:') && (host === 'ozon.ru' || host.endsWith('.ozon.ru'));
  } catch { return false; }
}
