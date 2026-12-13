import {describe,it,expect} from 'vitest';
import {inspectCommerce,withCommerceQuality,qualityCoverage,filled,OZON_FIELDS,ALI_FIELDS,WB_FIELDS,RETAIL_FIELDS} from './commerce-quality';
describe('shared quality contract',()=>{
  it('does not turn false, zero or absent values into an invented fact',()=>{
    expect([filled(false),filled(0),filled(null),filled([]),filled('  '),filled({a:null})]).toEqual([true,true,false,false,false,false]);
    const row=withCommerceQuality({price:0,available:false,composition:null},OZON_FIELDS,true);
    expect(row.dataQuality.fieldStates).toMatchObject({price:'present',available:'present',composition:'deferred',brand:'unknown'});
    expect(qualityCoverage([row]).fields.composition).toEqual({present:0,unknown:0,deferred:1,unsupported:0});
    expect(inspectCommerce({},ALI_FIELDS).fieldStates.composition).toBe('unsupported');
    expect(inspectCommerce({},WB_FIELDS).fieldStates.reviewCount).toBe('unsupported');
    expect(inspectCommerce({},RETAIL_FIELDS).fieldStates.variants).toBe('unsupported');
  });
  it('normalizes only explicit pack facts and never uses shipping weight as net weight',()=>{
    const record={title:'Example 200 мл',price:400,currency:'RUB',characteristics:[{name:'Объем одной упаковки',values:['200 мл']},{name:'Количество единиц',values:['2']},{name:'Вес товара',values:['600 г']}]};
    const result=inspectCommerce(record,OZON_FIELDS);
    expect(result.measures).toMatchObject({totalVolumeMl:400,unitsPerPack:2,totalNetMassG:null,regularPricePer100Ml:100,regularPricePerItem:200});
    expect(inspectCommerce({...record,characteristics:[{name:'Объем, мл',values:['200']}]},OZON_FIELDS).measures.totalVolumeMl).toBeNull();
    expect(inspectCommerce({...record,title:'Example 500 мл'},OZON_FIELDS).measures.totalVolumeMl).toBeNull();
  });
});

it('flags explicit formulation, format and duration discrepancies without rewriting fields',()=>{
  const p={title:'Example 48 часов',description:'Дезодорант стик',composition:'Water, Parfum, Glycerin',
    characteristics:[{name:'Формат дезодоранта',values:['Ролик']},{name:'Продолжительность действия',values:['72 часа']},{name:'Особенности состава',values:['Без отдушек']}]};
  const warnings=inspectCommerce(p,OZON_FIELDS).warnings.map(w=>w.code);
  expect(warnings).toEqual(expect.arrayContaining(['POSSIBLE_FORM_CONFLICT','POSSIBLE_DURATION_CONFLICT','POSSIBLE_FRAGRANCE_CONFLICT']));
  expect(p.composition).toBe('Water, Parfum, Glycerin');
});
