import type { DiagnosticCode, DiagnosticInput } from '../core/diagnostics';
import { boundedResponse, trackTransfer } from './transport';
import { createPlayClient } from '../../vendor/google-play-downloader/client.js';
import { buildApks, inspectApk, MAX_APKS_BYTES, readApkResponse } from '../../vendor/rustore-downloader/js/apks.js';
import type { StoreContext, StoreFile } from './types';

const workerOrigin = 'https://google-play-downloader.basil-as.workers.dev';
const workerAuth = workerOrigin + '/api/auth';
const workerAnonymousAuth = workerOrigin + '/api/auth?mode=anonymous';
const google = 'https://android.clients.google.com';
const packageRe = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
export const playOrigins = [
  workerOrigin + '/*',
  google + '/*', 'https://play.googleapis.com/*', 'https://*.googleusercontent.com/*',
];

interface PlayCookie {
  name?: string;
  value?: string;
}
interface Part {
  url: string;
  size: number;
  cookies: PlayCookie[];
}
interface Delivery {
  versionCode: number;
  base: Part;
  splits: Part[];
  additional: unknown[];
}
interface PlaySession {
  authToken: string;
  gsfId: string;
}
interface TransportState {
  lastStatus?: number;
}
type AuthResult =
  | { ok: true; session: PlaySession }
  | { ok: false; status?: number; fatal?: boolean };

const isolated: RequestInit = {
  redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
};

function playFailure(
  message: string,
  code: DiagnosticCode,
  stage: DiagnosticInput['stage'] = 'request',
  httpStatus?: number,
): Error {
  return Object.assign(new Error(message), {
    diagnosticCode: code,
    diagnosticStage: stage,
    ...(httpStatus != null ? { status: httpStatus } : {}),
  });
}

function encodeBase64UrlJson(value: Record<string, string>): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

// The web client encodes its FDFE headers in an internal relay URL. Decode
// locally and forward to the google-play-downloader Worker API (/api/fdfe/*)
// so User-Agent and Google Play headers are sent server-side reliably.
function workerTransport(ctx: StoreContext, state: TransportState) {
  let stopped = false;
  return async (input: string, init: RequestInit): Promise<Response> => {
    ctx.signal.throwIfAborted();
    if (stopped) throw Error();
    const relay = new URL(input);
    const target = new URL(relay.searchParams.get('url') ?? '');
    if (relay.origin !== 'https://corsproxy.io' || target.origin !== google || target.username || target.password
        || !/^\/fdfe\/(details|delivery|acquire|purchase)$/.test(target.pathname)) throw Error();
    const forwarded: Record<string, string> = {};
    for (const pair of relay.searchParams.getAll('reqHeaders')) {
      const i = pair.indexOf(':');
      if (i <= 0) throw Error();
      forwarded[pair.slice(0, i)] = pair.slice(i + 1);
    }
    const headers = new Headers();
    const contentType = new Headers(init.headers).get('content-type');
    if (contentType) headers.set('Content-Type', contentType);
    headers.set('X-Play-Headers', encodeBase64UrlJson(forwarded));
    const endpoint = `${workerOrigin}/api/fdfe${target.pathname.slice('/fdfe'.length)}${target.search}`;
    const response = await ctx.fetch(endpoint, {
      ...init, ...isolated, headers, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(30000)]),
    });
    if (!response.ok) state.lastStatus = response.status;
    const respType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (response.status === 429 || (response.status === 403 && respType.includes('application/json'))) {
      stopped = true;
      void response.body?.cancel();
      throw Object.assign(new Error('HTTP ' + response.status), { playStatus: response.status });
    }
    return boundedResponse(response, 8 * 1024 * 1024);
  };
}

async function fetchAuthSession(endpoint: string, body: string, ctx: StoreContext): Promise<AuthResult> {
  let response: Response;
  try {
    response = await ctx.fetch(endpoint, {
      ...isolated, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(30000)]),
    });
  } catch {
    ctx.signal.throwIfAborted();
    return { ok: false };
  }
  if (!response.ok) {
    const status = response.status;
    void response.body?.cancel();
    return { ok: false, status };
  }
  try {
    const session = await boundedResponse(response, 256 * 1024).json();
    if (!session?.authToken || !session.gsfId) return { ok: false, fatal: true };
    return { ok: true, session };
  } catch {
    ctx.signal.throwIfAborted();
    return { ok: false, fatal: true };
  }
}

async function resolveWithSession(
  id: string,
  session: PlaySession,
  ctx: StoreContext,
  state: TransportState,
): Promise<Delivery> {
  const client = createPlayClient(workerTransport(ctx, state));
  ctx.progress('Получение файлов Google Play');
  const { app, delivery } = await client.resolve(id, 'arm64', { signal: ctx.signal }, session);
  if (app.package !== id || delivery.versionCode !== app.versionCode) throw Error();
  return delivery;
}

async function resolvePlay(id: string, ctx: StoreContext): Promise<Delivery> {
  const profileClient = createPlayClient(async () => { throw Error(); });
  const body = JSON.stringify(profileClient.profileFor('arm64'));
  ctx.progress('Авторизация через API google-play-downloader · ARM64');

  const primaryState: TransportState = {};
  const primary = await fetchAuthSession(workerAuth, body, ctx);
  if (!primary.ok && primary.fatal) {
    throw playFailure(
      'Сервер google-play-downloader вернул некорректный ответ авторизации. Попробуйте веб-версию.',
      'HTTP_ERROR',
      'parse',
    );
  }

  let primaryError: unknown = null;
  if (primary.ok) {
    try {
      return await resolveWithSession(id, primary.session, ctx, primaryState);
    } catch (error) {
      ctx.signal.throwIfAborted();
      primaryError = error;
    }
  }

  ctx.progress('Резервная авторизация API google-play-downloader · ARM64');
  const anonState: TransportState = {};
  const anon = await fetchAuthSession(workerAnonymousAuth, body, ctx);
  if (!anon.ok && anon.fatal) {
    throw playFailure(
      'Сервер google-play-downloader вернул некорректный ответ авторизации. Попробуйте веб-версию.',
      'HTTP_ERROR',
      'parse',
    );
  }

  let anonError: unknown = null;
  if (anon.ok) {
    const sameSession = primary.ok
      && primary.session.authToken === anon.session.authToken
      && String(primary.session.gsfId) === String(anon.session.gsfId);
    if (!sameSession) {
      try {
        return await resolveWithSession(id, anon.session, ctx, anonState);
      } catch (error) {
        ctx.signal.throwIfAborted();
        anonError = error;
      }
    }
  }

  const errObj = (anonError ?? primaryError) as { code?: string; playStatus?: number } | null;
  const authStatus = (!anon.ok ? anon.status : undefined) ?? (!primary.ok ? primary.status : undefined);
  const status = errObj?.playStatus ?? anonState.lastStatus ?? primaryState.lastStatus ?? authStatus;

  if (errObj?.code === 'GEO_RESTRICTED') {
    throw playFailure(
      'Приложение недоступно в регионе профиля Google Play. Попробуйте веб-версию.',
      'BLOCKED',
      'request',
      status,
    );
  }
  if (status === 429) {
    throw playFailure(
      'Слишком много запросов к Google Play (HTTP 429). Повторите позже.',
      'RATE_LIMIT',
      'gate',
      429,
    );
  }
  if (!primary.ok && !anon.ok) {
    throw playFailure(
      status
        ? `Ошибка авторизации API google-play-downloader (HTTP ${status}). Попробуйте веб-версию.`
        : 'Не удалось подключиться к API google-play-downloader. Попробуйте веб-версию.',
      status === 401 || status === 403 ? 'BLOCKED' : status ? 'HTTP_ERROR' : 'NETWORK_ERROR',
      'request',
      status,
    );
  }
  throw playFailure(
    `Сервер google-play-downloader не выдал приложение для профиля ARM64${status ? ` (HTTP ${status})` : ''}. Попробуйте веб-версию.`,
    status === 401 || status === 403 ? 'BLOCKED' : status ? 'HTTP_ERROR' : 'UNAVAILABLE',
    'request',
    status,
  );
}

function trustedPart(part: Part): boolean {
  const u = new URL(part.url);
  return u.protocol === 'https:' && !u.port && !u.username && !u.password
    && (u.origin === google || u.hostname === 'play.googleapis.com' || u.hostname.endsWith('.googleusercontent.com'))
    && Number.isSafeInteger(part.size) && part.size > 0;
}

function workerDownloadUrl(part: Part): string {
  const headers: Record<string, string> = {};
  const cookieHeader = (part.cookies ?? [])
    .filter((cookie): cookie is { name: string; value?: string } => Boolean(cookie?.name))
    .map(cookie => `${cookie.name}=${cookie.value ?? ''}`)
    .join('; ');
  if (cookieHeader) headers.Cookie = cookieHeader;
  return `${workerOrigin}/api/download?url=${encodeURIComponent(part.url)}&h=${encodeBase64UrlJson(headers)}`;
}

async function fetchApkPart(
  part: Part,
  total: number,
  monitor: ReturnType<typeof trackTransfer>,
  ctx: StoreContext,
): Promise<Blob> {
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(600000)]);
  const needsWorker = part.cookies.some(cookie => Boolean(cookie?.name));
  let lastStatus: number | undefined;
  try {
    const proxied = await ctx.fetch(workerDownloadUrl(part), { ...isolated, signal });
    if (!proxied.ok) {
      lastStatus = proxied.status;
      void proxied.body?.cancel();
      throw Error('HTTP ' + proxied.status);
    }
    return await readApkResponse(monitor(proxied, part.size, total), part.size, signal);
  } catch (workerError) {
    ctx.signal.throwIfAborted();
    if (needsWorker) {
      throw Object.assign(workerError instanceof Error ? workerError : Error('Download failed'), { status: lastStatus });
    }
  }
  const direct = await ctx.fetch(part.url, { ...isolated, signal });
  if (!direct.ok) {
    lastStatus = direct.status;
    void direct.body?.cancel();
    throw Object.assign(Error('HTTP ' + direct.status), { status: lastStatus });
  }
  return await readApkResponse(monitor(direct, part.size, total), part.size, signal);
}

export async function downloadPlay(id: string, ctx: StoreContext): Promise<StoreFile> {
  if (!packageRe.test(id) || id.length > 255) throw playFailure('Некорректный пакет Google Play', 'FAILED', 'parse');
  ctx.signal.throwIfAborted();
  const delivery = await resolvePlay(id, ctx);
  const parts = [delivery.base, ...delivery.splits];
  if (delivery.additional.length) {
    throw playFailure('Нужны дополнительные файлы приложения. Используйте веб-версию.', 'UNSUPPORTED', 'parse');
  }
  if (!parts.every(trustedPart)) {
    throw playFailure('Не удалось подтвердить адрес или размер APK.', 'IDENTITY_MISMATCH', 'parse');
  }
  const total = parts.reduce((n, p) => n + p.size, 0);
  if (parts.length > 32 || total > MAX_APKS_BYTES) {
    throw playFailure('Превышен лимит в 32 APK или 512 МиБ.', 'TOO_LARGE', 'parse');
  }
  const monitor = trackTransfer(ctx.transfer);
  const blobs: Blob[] = [];
  for (const part of parts) {
    ctx.signal.throwIfAborted();
    ctx.progress(`Загрузка APK · ${blobs.length + 1} из ${parts.length}`);
    try {
      blobs.push(await fetchApkPart(part, total, monitor, ctx));
    } catch (error) {
      ctx.signal.throwIfAborted();
      const status = (error as { status?: number } | null)?.status;
      throw playFailure(
        `Не удалось получить полный APK через API google-play-downloader${status ? ` (HTTP ${status})` : ''}. Попробуйте веб-версию.`,
        status === 403 || status === 401 ? 'BLOCKED' : status ? 'HTTP_ERROR' : 'NETWORK_ERROR',
        'download',
        status,
      );
    }
  }
  ctx.progress('Проверка APK');
  const versionCode = delivery.versionCode;
  const stem = `${id}-${versionCode}-arm64`;
  if (parts.length === 1) {
    const blob = blobs[0]!;
    const manifest = await inspectApk(blob);
    if (manifest.packageName !== id || manifest.versionCode !== versionCode || manifest.split) {
      throw playFailure('APK не соответствует карточке приложения.', 'IDENTITY_MISMATCH', 'parse');
    }
    ctx.signal.throwIfAborted();
    return { filename: stem + '.apk', blob, apk:{packageName:id,versionCode,parts:1} };
  }
  const blob = await buildApks(blobs, { packageName: id, versionCode }, { signal: ctx.signal });
  ctx.signal.throwIfAborted();
  return { filename: stem + '.apks', blob, apk:{packageName:id,versionCode,parts:parts.length} };
}
