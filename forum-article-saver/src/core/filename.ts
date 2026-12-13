const BAD = /[<>:"/\\|?*\u0000-\u001f]/g;
const INVISIBLE_FORMAT = /[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

export function sanitize(s: string): string {
  return (s ?? '').replace(INVISIBLE_FORMAT, '').replace(BAD, '-').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').trim() || 'untitled';
}

// Preserve complete Unicode code points and leave room for the extension.
export function truncateFilename(value: string, bytes: number) {
  const encoder = new TextEncoder();
  let result = '';
  for (const char of value.normalize('NFC')) {
    bytes -= encoder.encode(char).length;
    if (bytes < 0) break;
    result += char;
  }
  return result.trim();
}

const p2 = (n: number) => String(n).padStart(2, '0');

export interface NameVars {
  title: string;
  site: string;
  id?: string;
  count?: number;
  now?: Date;
}

export function buildFilename(template: string, v: NameVars, ext: string, maxLen = 150): string {
  const d = v.now ?? new Date();
  const vars: Record<string, string> = {
    date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`,
    time: `${p2(d.getHours())}-${p2(d.getMinutes())}`,
    site: v.site,
    title: v.title,
    id: v.id ?? '',
    count: v.count == null ? '' : String(v.count),
  };
  const raw = template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? (vars[k] as string) : m));
  const base = truncateFilename(Array.from(sanitize(raw)).slice(0,maxLen).join(''),230);
  return `${base || 'untitled'}.${ext}`;
}
