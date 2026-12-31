"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {usePreferences} from "./preferences";
export function SupportNotifications(){
 const {locale}=usePreferences();const fr=locale==="fr";
 const [data,setData]=useState<{unreadIds:string[];waitingRequests:number|null}|null>(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
   const controller=new AbortController();let running=false;
   async function refresh(){if(running||document.visibilityState==="hidden")return;running=true;try{
     const r=await fetch("/api/support/notifications",{cache:"no-store",signal:controller.signal});if(!r.ok)throw Error();
     const next=await r.json();if(!controller.signal.aborted){setData(next);setFailed(false);}
   }catch{if(!controller.signal.aborted)setFailed(true);}finally{running=false;}}
   void refresh();const timer=setInterval(()=>void refresh(),60000);
   window.addEventListener("focus",refresh);window.addEventListener("support-updated",refresh);document.addEventListener("visibilitychange",refresh);
   return()=>{controller.abort();clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("support-updated",refresh);document.removeEventListener("visibilitychange",refresh);};
 },[]);
 return <nav aria-label={fr?"Notifications d’assistance":"Support notifications"} className="privacy-footer">
   <Link href="/support" className="button button-outline" title={failed?(fr?"État des réponses indisponible":"Reply status unavailable"):undefined}>{fr?"Assistance":"Support"}{!failed&&Boolean(data?.unreadIds.length)&&<strong> · {data!.unreadIds.length} {fr?"non lue(s)":"unread"}</strong>}{failed&&" · ?"}</Link>
   {!failed&&data?.waitingRequests!==null&&data?.waitingRequests!==undefined&&data.waitingRequests>0&&<Link href="/admin/requests" className="button button-outline">{data.waitingRequests} {fr?"à répondre":"awaiting reply"}</Link>}
 </nav>;
}
