import { describe, expect, it } from 'vitest';
import { authorizeExportInboxSender, parsePreparedExportRequest } from './export-inbox-model';

const root = 'moz-extension://test/';
describe('export inbox message boundary', () => {
  it('rejects unknown, malformed, empty and oversized transfers', () => {
    expect(parsePreparedExportRequest({ type: 'fas/other', filename: 'a.md', data: new ArrayBuffer(1) })).toBeNull();
    expect(parsePreparedExportRequest({ type: 'fas/prepare-file', filename: '../a.md', data: new ArrayBuffer(1) })?.filename).toBe('.._a.md');
    expect(parsePreparedExportRequest({ type: 'fas/prepare-file', filename: 'a.md', data: new ArrayBuffer(0) })).toBeNull();
    expect(parsePreparedExportRequest({ type: 'fas/prepare-file', filename: 'a.md', data: new ArrayBuffer(32 * 1024 * 1024 + 1) })).toBeNull();
  });
  it('accepts a bounded file and restricts senders to top-level web pages or extension UI', () => {
    expect(parsePreparedExportRequest({ type: 'fas/prepare-file', filename: 'a.md', data: new ArrayBuffer(1) })).not.toBeNull();
    expect(authorizeExportInboxSender({ url: 'https://example.org/', frameId: 0, tab: { id: 2 } }, root)).toBe(true);
    expect(authorizeExportInboxSender({ url: 'https://example.org/', frameId: 1, tab: { id: 2 } }, root)).toBe(false);
    expect(authorizeExportInboxSender({ url: 'https://example.org/', frameId: 0, tab: { id: 2, incognito: true } }, root)).toBe(false);
    expect(authorizeExportInboxSender({ url: root + 'popup.html', incognito: true }, root)).toBe(false);
    expect(authorizeExportInboxSender({ url: root + 'popup.html' }, root)).toBe(true);
  });
});
