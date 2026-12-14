import {describe,it,expect} from 'vitest';
import {inspectCommerce,withCommerceQuality,qualityCoverage,filled,compositionFromRecord,OZON_FIELDS,ALI_FIELDS,WB_FIELDS,RETAIL_FIELDS} from './commerce-quality';
describe('shared quality contract',()=>{
  it('does not turn false, zero or absent values into an invented fact',()=>{
    expect([filled(false),filled(0),filled(null),filled([]),filled('  '),filled({a:null})]).toEqual([true,true,false,false,false,false]);
    const row=withCommerceQuality({price:0,available:false,composition:null},OZON_FIELDS,true);
    expect(row.dataQuality.fieldStates).toMatchObject({price:'present',available:'present',composition:'deferred',brand:'unknown'});
    expect(qualityCoverage([row]).fields.composition).toEqual({present:0,unknown:0,deferred:1,unsupported:0});
    expect(inspectCommerce({},ALI_FIELDS).fieldStates.composition).toBe('unknown');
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

it('blocks misleading unit prices for ambiguous multipacks and grouped quantities',()=>{
  const make=(title:string,volume:string,count:string)=>({title,price:300,currency:'RUB',characteristics:[{name:'Объём, мл',values:[volume]},{name:'Количество в упаковке, шт',values:[count]}]});
  const large=inspectCommerce(make('Example 75 мл','1 003','1'),OZON_FIELDS);
  expect(large.measures.declaredVolumeMl).toBe(1003);
  expect(large.measures.regularPricePer100Ml).toBeNull();
  const pack=inspectCommerce(make('Example 2 шт.','150','150'),OZON_FIELDS);
  expect(pack.warnings.map(x=>x.code)).toContain('PACK_COUNT_CONFLICT');
  expect(pack.measures.regularPricePerItem).toBeNull();
  expect(inspectCommerce(make('Example 3 × 75 мл','265','3'),OZON_FIELDS).warnings.map(x=>x.code)).toContain('TITLE_VOLUME_DIFFERS');
  expect(inspectCommerce(make('Example 50 мл','50,013','1'),OZON_FIELDS).measures.regularPricePer100Ml).toBeNull();
});
it('flags conflicting scent and a scent field used for formula labels',()=>{
  const p={title:'Парфюмированный крем',description:'Крем без запаха',characteristics:[{name:'Аромат',values:['без запаха','с церамидами']}]};
  expect(inspectCommerce(p,OZON_FIELDS).warnings.map(x=>x.code)).toEqual(expect.arrayContaining(['POSSIBLE_SCENT_LABEL_CONFLICT','SCENT_FIELD_MAY_DESCRIBE_DIFFERENT_FORMULA']));
});
it('reads explicitly labelled ingredient fields, preserving order',()=>{
  expect(compositionFromRecord({description:'Полный состав (INCI)\nAqua, Glycerin\nСпособ применения: ежедневно.'})).toEqual({composition:'Aqua, Glycerin',compositionSource:'labelled-description'});
  expect(compositionFromRecord({characteristics:[{name:'Бьюти-ингредиенты',values:['Retinol']}]}).composition).toBeNull();
  expect(compositionFromRecord({specifications:{'Полный состав (INCI)':'Water, Glycerin'}}).composition).toBe('Water, Glycerin');
});

it('reports listing prices separately from verified ordinary prices',()=>{
  expect(inspectCommerce({price:null,listingPrice:579,currency:'RUB'},WB_FIELDS).fieldStates).toMatchObject({price:'unknown',listingPrice:'present'});
});
it('uses explicit retail volume and pack facts without treating package references as composition or shipping mass as net mass',()=>{
  const row={title:'Example 1000 мл',price:600,currency:'RUB',composition:'См. на упаковке',
    characteristics:[{name:'Объем товара',values:['1000 мл']},{name:'Комплектация',values:['1 шт']},
      {name:'Состав',values:['См. на упаковке']},{name:'Вес с упаковкой, г',values:['1100']}]};
  const quality=inspectCommerce(row,WB_FIELDS);
  expect(quality.measures).toMatchObject({unitsPerPack:1,totalVolumeMl:1000,totalNetMassG:null,regularPricePer100Ml:60});
  expect(quality.fieldStates.composition).toBe('unknown');
  expect(compositionFromRecord(row)).toEqual({composition:null,compositionSource:null});
  expect(row.characteristics[2]?.values).toEqual(['См. на упаковке']);
  expect(compositionFromRecord({description:'Ingredients: See packaging.'}).composition).toBeNull();
  expect(compositionFromRecord({characteristics:[{name:'Состав',values:['Water, Glycerin']}]}).composition).toBe('Water, Glycerin');
});
