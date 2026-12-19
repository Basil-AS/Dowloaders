import type {ComponentChildren} from 'preact';
type Props={kind:'loading'|'empty'|'error';children:ComponentChildren;action?:()=>void;actionLabel?:string};
/** Compact shared feedback for workspace lists; a failed fetch is not an empty list. */
export function AsyncState({kind,children,action,actionLabel}:Props){
  return <div class={'async-state '+kind} role={kind==='error'?'alert':'status'} aria-busy={kind==='loading'||undefined}>
    <span>{children}</span>
    {action&&actionLabel&&<button type="button" class="btn sm" onClick={action}>{actionLabel}</button>}
  </div>;
}
