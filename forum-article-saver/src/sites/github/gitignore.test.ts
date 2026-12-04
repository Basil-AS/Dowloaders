import { describe, expect, it } from 'vitest';
import { compileGitIgnore } from './gitignore';

describe('Gitingest-compatible ignore filtering', () => {
  it('respects root patterns, directories and ordered negations', () => {
    const ignored=compileGitIgnore([{path:'.gitignore',content:
      '# comment\n*.log\nnotes/\n!important.log\n/src/private.json\n'}]);
    expect(ignored('one.log')).toBe(true);
    expect(ignored('dir/two.log')).toBe(true);
    expect(ignored('important.log')).toBe(false);
    expect(ignored('src/private.json')).toBe(true);
    expect(ignored('lib/private.json')).toBe(false);
    expect(ignored('notes/deep/readme.md')).toBe(true);
    expect(ignored('src/index.ts')).toBe(false);
  });
  it('scopes nested rules and lets .gitingestignore override upstream entries', () => {
    const ignored=compileGitIgnore([
      {path:'.gitignore',content:'*.ts\n'},
      {path:'packages/ui/.gitignore',content:'!keep.ts\n'},
      {path:'packages/ui/.gitingestignore',content:'*.snap\n'},
    ]);
    expect(ignored('src/index.ts')).toBe(true);
    expect(ignored('packages/ui/keep.ts')).toBe(false);
    expect(ignored('packages/ui/test.snap')).toBe(true);
    expect(ignored('packages/api/test.snap')).toBe(false);
  });
  it('does not execute or interpret unknown ignore directives', () => {
    const ignored=compileGitIgnore([{path:'.gitignore',content:'\n#ignored\n\n!\n'}]);
    expect(ignored('README.md')).toBe(false);
  });
});
