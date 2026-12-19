import {execFileSync} from 'node:child_process';

const SHA_PATTERN=/^[a-f0-9]{7,40}$/i;

/** Return a reproducible public fingerprint without exposing local paths or environment details. */
export function resolveBuildIdentity(env:NodeJS.ProcessEnv=process.env,readGit:(args:string[])=>string=(args)=>execFileSync('git',args,{encoding:'utf8'}).trim()){
  let sha=env.FAS_BUILD_SHA||env.GITHUB_SHA;
  if(!SHA_PATTERN.test(sha||'')){
    try{sha=readGit(['rev-parse','--verify','HEAD']);}catch{return 'unknown';}
  }
  const revision=sha;
  if(typeof revision!=='string'||!SHA_PATTERN.test(revision))return 'unknown';
  let dirty='';
  try{
    if(readGit(['status','--porcelain','--untracked-files=all','--','.']))dirty='-dirty';
  }catch{return `${revision.slice(0,12)}-worktree-unknown`;}
  return `${revision.slice(0,12)}${dirty}`;
}
