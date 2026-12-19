import {describe,expect,it} from 'vitest';
import {verifiedExportCountLabel} from './collection-export-status';
import type {JsonExportCountManifest} from '../core/json-collection';

const manifest=(patch:Partial<JsonExportCountManifest>={}):JsonExportCountManifest=>({
  primary:{key:'products',expected:3,written:3},
  arrays:[{key:'sellers',expected:1,written:1}],status:'paused',scope:'market:ozon:listing',revision:7,
  ...patch,
});

describe('verified export count feedback',()=>{
  it('uses verified JSON counts and exposes paused collection state',()=>{
    expect(verifiedExportCountLabel(manifest(),true)).toBe('В файле: 3 товара · 1 продавец · сбор приостановлен');
    expect(verifiedExportCountLabel(manifest(),false)).toBe('3 products · 1 seller · capture paused');
  });
  it('uses Russian plural forms and omits absent seller arrays',()=>{
    expect(verifiedExportCountLabel(manifest({primary:{key:'products',expected:12,written:12},arrays:[],status:'stopped'}),true))
      .toBe('В файле: 12 товаров');
  });
  it('handles seller-only exports and continuing collection without claiming completion',()=>{
    expect(verifiedExportCountLabel(manifest({primary:{key:'products',expected:0,written:0},arrays:[{key:'sellers',expected:2,written:2}],status:'running'}),false))
      .toBe('0 products · 2 sellers · capture continues');
  });
});
