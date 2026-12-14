// Limit each operation even if the extension has broader permissions for other tools.
export function storeFetch(origins: string[], signal: AbortSignal, request = globalThis.fetch): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const allowed = origins.some(pattern => {
      const host = new URL(pattern).hostname;
      return host.startsWith('*.')
        ? url.hostname === host.slice(2) || url.hostname.endsWith(host.slice(1))
        : url.hostname === host;
    });
    if (!allowed || url.protocol !== 'https:' || url.port || url.username || url.password)
      throw Error('Недопустимый адрес загрузки');
    signal.throwIfAborted();
    return request(input, {
      ...init, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
    });
  };
}
