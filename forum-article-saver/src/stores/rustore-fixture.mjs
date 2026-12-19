import { storedZip } from '../../vendor/rustore-downloader/client.js';

// A minimal Android binary XML string pool and root element for offline tests.
// Fixture strings are ASCII and shorter than 128 bytes.
export async function fixtureApk(split = '', packageName = 'com.example.app', versionCode = 123) {
  const strings = ['manifest', 'package', packageName, 'http://schemas.android.com/apk/res/android', 'versionCode', 'split', split];
  const pool = [];
  const offsets = strings.map(text => {
    const offset = pool.length;
    pool.push(text.length, text.length, ...new TextEncoder().encode(text), 0);
    return offset;
  });
  while (pool.length % 4) pool.push(0);
  const start = 28 + 4 * strings.length;
  const poolSize = start + pool.length;
  const none = 0xffffffff;
  const attrs = [
    none, 1, 2, 0x03000008, 2,
    3, 4, none, 0x10000008, versionCode,
  ];
  if (split) attrs.push(none, 5, 6, 0x03000008, 6);
  const nodeSize = 36 + attrs.length * 4;
  const manifest = new Blob([
    new Uint32Array([0x00080003, 8 + poolSize + nodeSize,
      0x001c0001, poolSize, strings.length, 0, 256, start, 0, ...offsets]),
    new Uint8Array(pool),
    new Uint32Array([0x00100102, nodeSize, 1, none, none, 0, 0x00140014, attrs.length / 5, 0, ...attrs]),
  ]);
  return storedZip([{ name: 'AndroidManifest.xml', blob: manifest }]);
}
