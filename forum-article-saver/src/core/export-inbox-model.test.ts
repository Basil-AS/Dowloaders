import {it,expect} from 'vitest';
import {exportName,exportMime,inboxHasRoom,INBOX_MAX_FILE,INBOX_MAX_ITEMS,INBOX_MAX_BYTES} from './export-inbox-model';
it('sanitizes filenames and never opens exported HTML as extension-origin executable content',()=>{
  expect(exportName('../a/b.md')).toBe('.._a_b.md');
  expect(exportName('private.exe')).toBeNull();
  expect(exportMime('test.html')).toBe('application/octet-stream');
  expect(exportMime('test.zip')).toBe('application/zip');
});
it('bounds persistent mobile files without silently evicting older exports',()=>{
  expect(inboxHasRoom([],INBOX_MAX_FILE)).toBe(true);
  expect(inboxHasRoom([],INBOX_MAX_FILE+1)).toBe(false);
  expect(inboxHasRoom([],0)).toBe(false);
  expect(inboxHasRoom(Array.from({length:INBOX_MAX_ITEMS},()=>({size:1})),1)).toBe(false);
  expect(inboxHasRoom([{size:INBOX_MAX_BYTES}],1)).toBe(false);
});
