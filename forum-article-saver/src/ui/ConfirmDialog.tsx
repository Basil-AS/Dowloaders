import { createContext, type ComponentChildren } from 'preact';
import { useContext, useLayoutEffect, useRef, useState } from 'preact/hooks';

interface Confirmation { message:string; accept:string; cancel:string; action:()=>void; destructive:boolean }
type Ask=(message:string,action:()=>void,accept?:string,destructive?:boolean)=>void;
const Context=createContext<Ask>(()=>{throw Error('Missing confirmation provider');});
export const useConfirmDialog=()=>useContext(Context);

/** Styled DOM dialog, not the browser's blocking window.confirm. Actions
 * execute directly from the confirmation button's click (permission gestures). */
export function ConfirmProvider({children}:{children:ComponentChildren}){
  const [pending,setPending]=useState<Confirmation|null>(null);
  const latest=useRef<Confirmation|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const cancelButton=useRef<HTMLButtonElement>(null);
  const ask:Ask=(message,action,accept,destructive=true)=>{
    if(latest.current)return;
    const ru=document.documentElement.lang==='ru';
    const request={message,action,accept:accept??(ru?'Удалить':'Delete'),cancel:ru?'Отмена':'Cancel',destructive};
    latest.current=request;setPending(request);
  };
  const finish=(accepted:boolean)=>{
    const request=latest.current;
    if(!request)return;
    latest.current=null;
    dialog.current?.close();setPending(null);
    if(accepted)request.action();
  };
  useLayoutEffect(()=>{
    if(pending&&!dialog.current?.open){dialog.current?.showModal();cancelButton.current?.focus();}
  },[pending]);
  return <Context.Provider value={ask}>{children}
    <dialog class="fas-confirm" ref={dialog} aria-labelledby="fas-confirm-title" aria-describedby="fas-confirm-text"
      onCancel={e=>{e.preventDefault();finish(false);}}>
      {pending&&<><h2 id="fas-confirm-title">{document.documentElement.lang==='ru'?'Подтверждение':'Confirmation'}</h2>
      <p id="fas-confirm-text">{pending.message}</p>
      <div class="fas-confirm-actions">
        <button ref={cancelButton} type="button" class="btn" onClick={()=>finish(false)}>{pending.cancel}</button>
        <button type="button" class={'btn '+(pending.destructive?'danger':'primary')} onClick={()=>finish(true)}>{pending.accept}</button>
      </div></>}
    </dialog>
  </Context.Provider>;
}
