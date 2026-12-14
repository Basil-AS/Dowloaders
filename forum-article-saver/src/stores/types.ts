export interface StoreContext {
  signal: AbortSignal;
  fetch: typeof fetch;
  progress: (message: string) => void;
}
export interface StoreFile {
  filename: string;
  blob: Blob;
}
