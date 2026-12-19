import type {Lang} from '../core/types';

/** «14:05», «Вчера, 14:05», «3 окт.» — коротко и по-человечески. */
export function fmtWhen(ts: number, lang: Lang, now = Date.now()): string {
  const d = new Date(ts);
  if(!Number.isFinite(d.getTime()))return '—';
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86_400_000);
  const time = d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  if (days === 0) return time;
  if (days === 1) return `${new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-1, 'day')}, ${time}`;
  return d.toLocaleDateString(lang, { day: 'numeric', month: 'short' });
}
