"use client";
import {useRef,useState} from "react";
import {FileDown,LoaderCircle} from "lucide-react";
import {usePreferences} from "./preferences";
import type {WordBlock} from "@/lib/word-export";
export function WordDownload({source,name,language,disabled=false,onRequestCheck}:{source:()=>HTMLElement|WordBlock[]|null;name:string;language?:string;disabled?:boolean;onRequestCheck?:(executeDownload:()=>Promise<void>)=>void}){
 const {locale}=usePreferences();const fr=locale==="fr";const lock=useRef(false);const [busy,setBusy]=useState(false),[error,setError]=useState(false);
 async function download(){if(lock.current)return;lock.current=true;setBusy(true);setError(false);try{
  const content=source();if(!content)throw Error("NO_PREVIEW");
  const {documentBlocks,makeWordDocument}=await import("@/lib/word-export");
  const blob=await makeWordDocument(Array.isArray(content)?content:documentBlocks(content),language??locale);
  const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download=(name.replace(/[^\p{L}\p{N}_-]+/gu,"-").slice(0,100)||"document")+".docx";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 }catch{setError(true);}finally{lock.current=false;setBusy(false);}}
 return <span className="word-download"><button type="button" className="button button-outline small-button" disabled={disabled||busy} aria-busy={busy} title={fr?"Document Word modifiable ; mise en page simplifiée":"Editable Word document; simplified layout"} onClick={()=>{if(onRequestCheck)onRequestCheck(download);else void download();}}>{busy?<LoaderCircle size={17} className="spin"/>:<FileDown size={17}/>} {busy?(fr?"Préparation…":"Preparing…"):(fr?"Télécharger Word (.docx)":"Download Word (.docx)")}</button>{error&&<span role="alert" className="inline-error">{fr?"Export impossible. Réessayez ; votre document est conservé.":"Export failed. Retry; your document is preserved."}</span>}</span>;
}
