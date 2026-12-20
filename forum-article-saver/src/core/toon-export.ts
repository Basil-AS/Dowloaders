import {encode} from '@toon-format/toon';

/** Use JSON semantics before encoding: undefined object properties are omitted,
 * non-finite numbers become null, and IDs remain strings. */
export function encodeToon(value:unknown):string {
  const json=JSON.stringify(value);
  if(json===undefined)throw Error('TOON_UNSERIALIZABLE');
  return encode(JSON.parse(json),{indentSize:2});
}
