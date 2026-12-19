import type {JsonExportCountManifest} from '../core/json-collection';

/** Shared user-facing export errors. Never display raw storage internals. */
export function collectionExportErrorLabel(error:unknown,ru:boolean):string{
  const code=error instanceof Error?error.message:'';
  if(code==='RECORDING_STORAGE_EXPORT_CHANGED'||code==='OZON_STORAGE_EXPORT_CHANGED'||code==='RECORDING_CHANGED')
    return ru?'Запись изменилась. Приостановите сбор и повторите.':'Recording changed. Pause capture and retry.';
  if(code==='EMPTY_RECORDING')return ru?'Нет собранных данных.':'No recorded data.';
  return ru?'Не удалось подготовить файл. Повторите.':'Could not prepare file. Retry.';
}

/** Count feedback is shown only when the JSON serializer completed its exact
 * expected-vs-emitted checks. This describes the file, not unfinished queue work. */
export function verifiedExportCountLabel(manifest:JsonExportCountManifest,ru:boolean):string{
  const products=manifest.primary.written;
  const sellers=manifest.arrays.find(array=>array.key==='sellers')?.written;
  const plural=(n:number,one:string,few:string,many:string)=>n%10===1&&n%100!==11?one:n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?few:many;
  const parts=[ru
    ?`В файле: ${products} ${plural(products,'товар','товара','товаров')}`
    :`${products} ${products===1?'product':'products'}`];
  if(sellers!==undefined&&sellers>0)parts.push(ru
    ?`${sellers} ${plural(sellers,'продавец','продавца','продавцов')}`
    :`${sellers} ${sellers===1?'seller':'sellers'}`);
  if(manifest.status==='paused')parts.push(ru?'сбор приостановлен':'capture paused');
  else if(manifest.status==='running')parts.push(ru?'сбор продолжается':'capture continues');
  return parts.join(' · ');
}
