// Minimal synthetic protobuf field encoder, shared by unit and installed-browser fixtures.
const encoder=new TextEncoder();
const varint=value=>value<128?[value]:[(value&127)|128,...varint(value>>>7)];
export function playField(key,value){
  if(typeof value==='number')return [...varint(key*8),...varint(value)];
  const bytes=typeof value==='string'?[...encoder.encode(value)]:value;
  return [...varint(key*8+2),...varint(bytes.length),...bytes];
}
