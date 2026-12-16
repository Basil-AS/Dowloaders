// Adapt only the upstream request definitions. Its website bootstrap, storage
// and proxy selection must not run inside a privileged extension page.
export function wrapRustore(apks, patch) {
  function section(pattern) {
    const matches = [...patch.matchAll(pattern)];
    if (matches.length !== 1) throw new Error('RuStore API shape changed. Review the browser adapter.');
    return matches[0][0];
  }
  const version = section(/^    const FALLBACK_VERSION_CODE = "\d+";$/gm);
  const info = section(/^        info\(packageName, signal\).*,$/gm);
  const downloads = section(/^        downloadV2\(appId, signal\) \{[^]*?^        downloadV1\(appId, signal\) \{[^]*?^        \}$/gm);
  return `${apks}
${version}
export { FALLBACK_VERSION_CODE };
export function createRuStoreApi(request) {
    return {
${info}
${downloads}
    };
}
`;
}
