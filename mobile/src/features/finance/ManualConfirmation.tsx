import React,{createContext,useContext,useState} from 'react';
import type {PostingChoice} from '../../../../shared/manual-draft';

type Confirmation={last?:PostingChoice;transactionId?:string;status?:'saved'|'undone'|'check'};
function useConfirmationState(){
  return useState<Confirmation>({});
}
const Context=createContext<ReturnType<typeof useConfirmationState>|null>(null);

// Pulse and Activity have separate, retained controllers in one signed-in shell.
export function ManualConfirmation({children}:{children:React.ReactNode}){
  return <Context.Provider value={useConfirmationState()}>{children}</Context.Provider>;
}

export function useManualConfirmation(){
  const local=useConfirmationState();
  return useContext(Context)??local;
}

// Undo targets revision zero. Editing or deleting that payment invalidates it.
export function useRetireSavedPayment(){
  const [,confirm]=useManualConfirmation();
  return (id:string)=>confirm(current=>current.transactionId===id?{last:current.last}:current);
}
