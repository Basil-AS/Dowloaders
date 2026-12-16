// Adapt upstream classic scripts at sync time, never in the extension runtime.
// Keep the protobuf codec and delivery flow, exclude DOM hooks and web auth.
export function wrapPlay(client, fixes) {
  const boundary = '\nwindow.fetch = async ';
  if (fixes.split(boundary).length !== 2 || !fixes.includes('async function resolveWithAuth(')
      || !client.includes('root.GooglePlayClient = api;')) {
    throw new Error('Review Google Play client interface before updating');
  }
  // Upstream skips unrecognised splits. Never pass an incomplete set to the packer.
  const split = 'if (url) result.splits.push(';
  if (client.split(split).length !== 2) throw new Error('Review Google Play split handling');
  const source = client.replace(split, 'if (!url) throw Error("Invalid split"); result.splits.push(');
  return `export function createPlayClient(fetch) {
  const globalThis = { crypto, fetch };
  const window = globalThis;
  const module = undefined, localStorage = undefined;
  ${source}
  ${fixes.slice(0, fixes.indexOf(boundary))}
  return { profileFor: B.profileFor, resolve: resolveWithAuth };
}\n`;
}
