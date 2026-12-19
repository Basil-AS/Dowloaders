import {describe,expect,it} from 'vitest';
import {resolveBuildIdentity} from '../../scripts/build-identity';

describe('build identity',()=>{
  it('uses the CI revision without exposing unrelated environment values',()=>{
    expect(resolveBuildIdentity({GITHUB_SHA:'abcdef0123456789abcdef0123456789abcdef01'},()=>''))
      .toBe('abcdef012345');
  });
  it('marks a locally modified source tree instead of claiming an exact clean revision',()=>{
    const calls:string[][]=[];
    const git=(args:string[])=>{calls.push(args);return args[0]==='rev-parse'?'0123456789abcdef0123456789abcdef01234567':' M src/ui/App.tsx';};
    expect(resolveBuildIdentity({},git)).toBe('0123456789ab-dirty');
    expect(calls).toHaveLength(2);
  });
  it('fails closed when no valid source revision is available',()=>{
    expect(resolveBuildIdentity({FAS_BUILD_SHA:'not-a-sha'},()=>{throw Error('git unavailable');})).toBe('unknown');
  });
  it('validates explicit build revisions',()=>{
    expect(resolveBuildIdentity({FAS_BUILD_SHA:'1234567890abcdef'},()=>''))
      .toBe('1234567890ab');
  });
});
