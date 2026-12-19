import {describe,expect,it} from 'vitest';
import {getManifestVersionName} from './build-metadata';

describe('manifest build label',()=>{
  it('returns a bounded human-readable build fingerprint',()=>{
    expect(getManifestVersionName({version_name:'4.0.0 (abcdef012345)'})).toBe('4.0.0 (abcdef012345)');
    expect(getManifestVersionName({version_name:'x'.repeat(81)})).toBeUndefined();
    expect(getManifestVersionName(null)).toBeUndefined();
  });
});
