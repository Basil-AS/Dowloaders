export function fixtureExtensionZip():Promise<Blob>;
export function fixtureCrx(algorithm?:'rsa'|'ecdsa'):Promise<{blob:Blob;id:string;archiveOffset:number}>;
