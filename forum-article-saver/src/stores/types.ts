export interface StoreContext {
  signal: AbortSignal;
  fetch: typeof fetch;
  transfer?: (received: number, total: number) => void;
  progress: (message: string) => void;
}
export interface StoreFile {
  filename: string;
  blob: Blob;
  version?:string;
  sha256?:string;
  hashMatched?:boolean;
  /** CRX developer-key identity and signatures, not store publisher trust. */
  identitySignatureVerified?:boolean;
  /** Manifest identity and split count; not an APK signature attestation. */
  apk?:{packageName:string;versionCode:number;parts:number};
}
