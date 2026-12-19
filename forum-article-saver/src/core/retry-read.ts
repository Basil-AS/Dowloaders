/** Retry only a transient failed read, once, on the same queued identity.
 * The provider retains its normal pacing and restriction/cooldown checks.
 * Partial captures, challenges, cancellation and identity conflicts are final. */
export async function retryReadOnce<T extends {capture?:unknown;error?:string;blocked?:boolean}>(
  read:()=>Promise<T>,allowed:()=>Promise<boolean>,onRetry:()=>void=()=>{},
):Promise<T>{
  const first=await read();
  if(first.blocked||first.capture||!['DETAILS_MISSING','TIMEOUT','MESSAGING'].includes(first.error??'')||!await allowed())return first;
  onRetry();return read();
}
