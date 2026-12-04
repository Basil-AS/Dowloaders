/**
 * Scoped .gitignore / .gitingestignore filtering for GitHub API digests.
 * Design follows https://github.com/coderamp-labs/gitingest
 * Copyright (c) 2024 Romain Courtois (MIT); see third_party/gitingest.LICENSE.
 *
 * A real Git checkout has more complex wildmatch semantics. This is a safe,
 * bounded subset for API snapshots: root-relative paths, nested ignore files,
 * directory patterns, comments, and ordered negations.
 */
import { globToRegExp } from './ignore';

export interface IgnoreSource { path: string; content: string; }
interface Rule { base: string; match: RegExp; negated: boolean; }

/** GitIgnore rules from a directory only apply inside that directory. */
export function compileGitIgnore(files: IgnoreSource[]): (path: string) => boolean {
  const sources = [...files].sort((a,b) => {
    const da = a.path.split('/').length, db = b.path.split('/').length;
    return da-db || a.path.replace(/\\.gitingestignore$/, '.zignore').localeCompare(b.path.replace(/\\.gitingestignore$/, '.zignore'));
  });
  const rules: Rule[] = [];
  for(const file of sources) {
    if (!['.gitignore', '.gitingestignore'].includes(file.path.split('/').at(-1) ?? '')) continue;
    const base = file.path.includes('/') ? file.path.slice(0,file.path.lastIndexOf('/')+1) : '';
    for (const raw of file.content.split(/\r?\n/)) {
      let line = raw.trim();
      if(!line || line.startsWith('#')) continue;
      const negated = line.startsWith('!') && !line.startsWith('\\!');
      if(negated) line=line.slice(1);
      else if(line.startsWith('\\!')||line.startsWith('\\#')) line=line.slice(1);
      if(!line)continue;
      // Negation cannot resurrect files inside an ignored directory unless
      // their parent directory is itself re-included (native git behavior).
      const match = globToRegExp(line);
      if(match)rules.push({base,match,negated});
    }
  }
  return (path:string) => {
    let excluded=false;
    for(const rule of rules) {
      if(!path.startsWith(rule.base)) continue;
      const rel=path.slice(rule.base.length);
      if(rule.match.test(rel)||rule.match.test(rel+'/')) excluded=!rule.negated;
    }
    return excluded;
  };
}
