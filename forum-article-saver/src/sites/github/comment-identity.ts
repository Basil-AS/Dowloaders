/** Stable comment identifiers for normalized exports and reply references. */
export function githubCommentId(id: string | number | undefined, parts: readonly unknown[]): { id: string; fallback: boolean } {
  if (id !== undefined && id !== null && String(id)) return { id: `gh-comment:${String(id)}`, fallback: false };

  // FNV-1a 64 keeps malformed/legacy fixtures deterministic without putting
  // comment text into the exported ID. Source URL and parent context should be
  // included by callers to keep identical comments in separate threads apart.
  const source = parts.map(value => String(value ?? '')).join('\u001f');
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < source.length; i++) {
    hash ^= BigInt(source.charCodeAt(i));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return { id: `gh-comment:fallback-${hash.toString(16).padStart(16, '0')}`, fallback: true };
}

/** Human-sized reference for Markdown/TXT; JSON retains the full source ID. */
export function githubCommentLabel(id: string | number): string {
  const raw=String(id).replace(/^gh-comment:/,'');
  if(/^\d+$/.test(raw))return `c${raw}`;
  if(/^c\d+$/.test(raw))return raw;
  return `c${raw.slice(-6)}`;
}
