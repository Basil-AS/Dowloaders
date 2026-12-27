import {it,expect} from 'vitest';
import {exportName,exportMime,inboxHasRoom,INBOX_MAX_FILE,INBOX_MAX_ITEMS,INBOX_MAX_BYTES} from './export-inbox-model';
it('sanitizes filenames and never opens exported HTML as extension-origin executable content',()=>{
  expect(exportName('../a/b.md')).toBe('.._a_b.md');
  expect(exportName('private.exe')).toBeNull();
  expect(exportName('app.apk')).toBe('app.apk');
  expect(exportName('app.apks')).toBe('app.apks');
  expect(exportName('ext.crx')).toBe('ext.crx');
  expect(exportName('addon.xpi')).toBe('addon.xpi');
  expect(exportMime('test.html')).toBe('application/octet-stream');
  expect(exportMime('app.apk')).toBe('application/octet-stream');
  expect(exportMime('app.apks')).toBe('application/octet-stream');
  expect(exportMime('ext.crx')).toBe('application/octet-stream');
  expect(exportMime('addon.xpi')).toBe('application/octet-stream');
  expect(exportMime('test.zip')).toBe('application/zip');
});
it('bounds persistent mobile files without silently evicting older exports',()=>{
  expect(inboxHasRoom([],INBOX_MAX_FILE)).toBe(true);
  expect(inboxHasRoom([],INBOX_MAX_FILE+1)).toBe(false);
  expect(inboxHasRoom([],0)).toBe(false);
  expect(inboxHasRoom(Array.from({length:INBOX_MAX_ITEMS},()=>({size:1})),1)).toBe(false);
  expect(inboxHasRoom([{size:INBOX_MAX_BYTES}],1)).toBe(false);
});
