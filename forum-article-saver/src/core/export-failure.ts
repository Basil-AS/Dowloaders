export const EXPORT_FAILURE_CODES=['NO_POSTS','PAGINATION','WRONG_PAGE','SITE_ERROR','VERIFICATION','HTTP_ERROR','REQUEST_FAILED','NO_MESSAGES','NO_ARTICLE','INJECT_FAILED','NO_RESPONSE','UNSUPPORTED','FAILED','TIMEOUT','CACHE_UNAVAILABLE','BUFFER_LIMIT','INTERRUPTED','BUSY'] as const;
export type ExportFailureCode=typeof EXPORT_FAILURE_CODES[number];
export interface ExportFailureDetail{layout?:'mobile'|'desktop'|'unknown';discovered?:number;httpStatus?:number}
export class ExportReadError extends Error {
  constructor(public code:ExportFailureCode,message:string,public detail?:ExportFailureDetail){
    super(message);this.name='ExportReadError';
  }
}
