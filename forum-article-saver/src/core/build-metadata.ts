export function getManifestVersionName(manifest:unknown):string|undefined{
  if(typeof manifest!=='object'||manifest===null)return undefined;
  const value=(manifest as {version_name?:unknown}).version_name;
  return typeof value==='string'&&value.length<=80?value:undefined;
}
