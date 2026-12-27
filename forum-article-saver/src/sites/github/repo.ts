import { getText, HttpError, PausedError, RateLimitError, runPool } from '../../core/http';
import { tFor } from '../../core/i18n';
import type { Ctx, ExtractOptions, Meta, ParsedDoc, ProgressFn, RepoFile } from '../../core/types';
import { GitHubApi, NotFoundError } from './api';
import { DEFAULT_IGNORE, isReadme, makeMatcher, parsePatterns } from './ignore';
import { compileGitIgnore, type IgnoreSource } from './gitignore';
import { getCompleteGitTree, type GitTreeEntry } from './complete-tree';
import { estimateTokens, fmtTokens, renderTree } from './tree';
import type { GhRef } from './url';

/** Репозитории тяжелее этого (по данным GitHub, КБ) не разбираем: это сотни мегабайт текста. */
export const MAX_REPO_KB = 400_000;
export const MAX_FILES = 1500;
/** Bound output memory and extension message payloads on every browser. */
export const MAX_DIGEST_BYTES = 12 * 1024 * 1024;
const RAW = 'https://raw.githubusercontent.com';

type TreeEntry = GitTreeEntry;

/** Не текст: в начале встречаются нулевые байты или много символов замены. */
export const looksBinary = (text: string): boolean => {
  const head = text.slice(0, 4000);
  if (head.includes('\u0000')) return true;
  let bad = 0;
  for (const ch of head) if (ch === '�') bad++;
  return head.length > 0 && bad / head.length > 0.02;
};

/** Дайджест репозитория в духе gitingest: структура каталогов + содержимое файлов, готовое для LLM. */
export async function extractRepo(ctx: Ctx, g: GhRef, o: ExtractOptions, progress: ProgressFn): Promise<ParsedDoc> {
  const L = tFor(o.lang);
  const f = ctx.bgFetch ?? ctx.fetch;
  const api = new GitHubApi(f, ctx.cache, { cachedOnly: !!o.partial, signal: ctx.signal });
  const { owner, repo } = g;
  progress({ done: 0, total: 1 });

  const info = (await api.get<any>(`/repos/${owner}/${repo}`)).data;
  // Size alone is not a reason to reject a bounded, text-only digest.

  // Ветка в адресе может содержать «/»: перебираем возможные границы «ветка | путь» и проверяем по API.
  // GitHub resolves ambiguous /tree/ URLs via longest matching ref.
  const cands = g.refPath.length
    ? Array.from({length:Math.min(12,g.refPath.length)},(_,i)=>({ref:g.refPath.slice(0,i+1).join('/'),path:g.refPath.slice(i+1).join('/')})).reverse()
    : [{ref:info.default_branch as string,path:''}];
  let sha = '';
  let ref = '';
  let sub = '';
  for (const candidate of cands) {
    const c=candidate.ref;
    try {
      sha = String((await api.get<string>(`/repos/${owner}/${repo}/commits/${encodeURIComponent(c)}`, { Accept: 'application/vnd.github.sha' })).data).trim();
      ref = c;
      sub = g.blob ? '' : candidate.path;
      break;
    } catch (e) {
      if (e instanceof NotFoundError || (e instanceof HttpError && e.status === 422)) continue;
      throw e;
    }
  }
  if (!sha) throw new NotFoundError(`${owner}/${repo}@${g.refPath.join('/')}`);

  const entries = await getCompleteGitTree(api,owner,repo,sha);
  const warnings: string[] = [];
  if (typeof info.size === 'number' && info.size > MAX_REPO_KB)
    warnings.push(o.lang==='ru'?'Большой репозиторий: применены лимиты файлов и размера':'Large repository: file and size limits applied');
  // Gitingest honors .gitignore and .gitingestignore. Fetch only ignore
  // files advertised by this pinned tree, never arbitrary branch HTML.
  // Rules are kept separate from user masks; default secret exclusions win.
  const ignored = makeMatcher([...DEFAULT_IGNORE, ...parsePatterns(o.github.exclude)]);
  const includeList = parsePatterns(o.github.include);
  const included = includeList.length ? makeMatcher(includeList) : null;
  const maxBytes = o.github.maxFileKb * 1024;
  const prefix = sub ? `${sub}/` : '';
  const rel = (p: string) => (prefix ? p.slice(prefix.length) : p);
  const url = (p: string) => `${RAW}/${owner}/${repo}/${sha}/${p.split('/').map(encodeURIComponent).join('/')}`;
  const ignoreEntries = entries.filter(e =>
    (e.path.split('/').at(-1) === '.gitignore' || e.path.split('/').at(-1) === '.gitingestignore') &&
    e.type === 'blob');
  const ignoreSources: IgnoreSource[] = [];
  if (ignoreEntries.length > 40 || ignoreEntries.some(e => (e.size ?? 0) > 64 * 1024)) {
    throw new Error(o.lang === 'ru'
      ? 'Слишком много правил игнорирования: ограничьте выбранную папку'
      : 'Too many ignore rules: select a smaller repository folder');
  }
  for (const entry of ignoreEntries) {
    const cacheKey = `gh:ignore:${owner}/${repo}:${sha}:${entry.path}`;
    const saved = ctx.cache.get<string>(cacheKey);
    if (typeof saved === 'string') { ignoreSources.push({ path: entry.path, content: saved }); continue; }
    if (o.partial) throw new Error('GitHub ignore rules are not cached for partial export');
    try {
      const content = await getText(f, url(entry.path));
      ctx.cache.set(cacheKey, content);
      ignoreSources.push({ path: entry.path, content });
    } catch (error) {
      if (error instanceof RateLimitError) throw error;
      throw new Error(o.lang === 'ru'
        ? `Не удалось прочитать ${entry.path}: экспорт остановлен для защиты исключённых файлов`
        : `Cannot read ${entry.path}; refusing to export potentially ignored files`);
    }
  }
  const gitIgnored = compileGitIgnore(ignoreSources);

  let tooLarge = 0;
  let candidates = entries.filter(e => e.type === 'blob' && e.mode !== '120000' &&
    (e.size ?? 0) >= 0 && e.path.startsWith(prefix) &&
    !ignored(e.path) && !gitIgnored(e.path) && (!included || included(rel(e.path))));
  candidates = candidates.filter(e => (e.size ?? 0) <= maxBytes || (tooLarge++, false));
  candidates.sort((a, b) => Number(isReadme(rel(b.path))) - Number(isReadme(rel(a.path))) || a.path.localeCompare(b.path));
  let overLimit = 0;
  if (candidates.length > MAX_FILES) {
    overLimit = candidates.length - MAX_FILES;
    candidates = candidates.slice(0, MAX_FILES);
  }
  // Estimate output cost *before* fetching content. On an MV3 worker an
  // unbounded digest can exhaust memory or exceed message limits.
  let estimatedBytes = 0, overBudget = 0;
  candidates = candidates.filter(e => {
    const size = e.size ?? 0;
    if (estimatedBytes + size > MAX_DIGEST_BYTES) { overBudget++; return false; }
    estimatedBytes += size;
    return true;
  });
  if (!candidates.length) throw new Error(L('e_no_files'));

  const key = (e: TreeEntry) => `gh:file:${owner}/${repo}:${e.sha}`;
  const total = candidates.length;
  let done = candidates.filter(e => ctx.cache.has(key(e))).length; // уже скачанное с прошлой попытки
  const doneCount = () => done;

  if (!o.partial) {
    try {
      await runPool(
        candidates.filter(e => !ctx.cache.has(key(e))),
        Math.min(o.concurrency, 6),
        async e => {
          ctx.signal?.throwIfAborted();
          try {
            const content = await getText(f, url(e.path), 'utf-8', { signal: ctx.signal });
            ctx.cache.set(key(e), looksBinary(content) ? { skip: 'binary' } : { text: content });
          } catch (err) {
            if (ctx.signal?.aborted) throw err;
            // Never silently export a repository with missing source files.
            throw new Error(`Cannot fetch ${e.path}: ${(err as Error).message ?? String(err)}`, { cause: err });
          }
          done++;
          progress({ done, total });
        },
        Math.min(o.delayMs, 100),
        e => !!ctx.signal?.aborted || e instanceof RateLimitError || (e instanceof Error && e.cause instanceof RateLimitError),
      );
    } catch (e) {
      if (ctx.signal?.aborted) throw e;
      const rate = e instanceof RateLimitError ? e : (e instanceof Error && e.cause instanceof RateLimitError ? e.cause : null);
      if (!rate) throw e;
      throw new PausedError(L('w_paused', { site: 'GitHub', status: rate.status, done: doneCount(), total }), doneCount(), total, rate.resetAt ?? (rate.retryAfterMs != null ? Date.now() + rate.retryAfterMs : null));
    }
  }

  const files: RepoFile[] = [];
  let binary = 0;
  let failed = 0;
  let missing = 0;
  for (const e of candidates) {
    const c = ctx.cache.get<{ text?: string; skip?: string }>(key(e));
    if (!c) missing++;
    else if (c.skip === 'binary') binary++;
    else if (c.skip) failed++;
    else if (typeof c.text === 'string') files.push({ path: rel(e.path), content: c.text.replace(/\r\n/g, '\n') });
  }
  if ((failed || missing) && !o.partial) {
    throw new Error(o.lang==='ru'
      ? `Неполная выгрузка: не удалось получить ${failed+missing} файлов. Повторите экспорт.`
      : `Incomplete GitHub export: ${failed+missing} files were not downloaded. Retry.`);
  }
  if (!files.length) throw new Error(L('e_no_files'));

  const skipped = [
    tooLarge && L('w_skip_large', { n: tooLarge, kb: o.github.maxFileKb }),
    binary && L('w_skip_binary', { n: binary }),
    overLimit && L('w_skip_over', { n: overLimit, max: MAX_FILES }),
    overBudget && (o.lang === 'ru' ? `${overBudget} файлов исключено из-за лимита архива 12 МБ` : `${overBudget} files exceeded the 12 MB digest budget`),

    failed && L('w_skip_failed', { n: failed }),
    missing && L('w_partial', { done: total - missing, total }),
  ].filter(Boolean) as string[];
  if (skipped.length) warnings.push(`${L('w_skipped')}: ${skipped.join('; ')}`);

  const treeText = renderTree(files.map(x => x.path), sub ? `${repo}/${sub}` : repo);
  const tokens = estimateTokens(files.reduce((n, x) => n + x.content.length + x.path.length + 8, 0) + treeText.length);
  const meta: Meta[] = [
    [L('m_ref'), `${ref} (${sha.slice(0, 7)})`],
    [L('m_files'), String(files.length)],
    [L('m_tokens'), fmtTokens(tokens)],
  ];
  if (info.description) meta.push([L('m_desc'), String(info.description), true]);
  if (info.private) meta.push([L('m_private'), '✓', true]);

  return {
    id: `${owner}-${repo}`,
    site: 'github.com',
    kind: 'repo',
    title: sub ? `${owner}/${repo}/${sub}` : `${owner}/${repo}`,
    url: `https://github.com/${owner}/${repo}${sub ? `/tree/${ref}/${sub}` : ''}`,
    meta,
    body: '',
    items: [],
    totalItems: null,
    tree: treeText,
    files,
    warnings,
  };
}
