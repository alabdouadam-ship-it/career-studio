"use client";
import {useEffect,useState} from "react";
import {MessagesSquare} from "lucide-react";
import {usePreferences} from "./preferences";
export function ExchangeNotifications(){const {locale}=usePreferences();const fr=locale==="fr";const [count,setCount]=useState(0);
 useEffect(()=>{let live=true;let busy=false;const controller=new AbortController();const refresh=async()=>{if(busy||document.visibilityState==="hidden")return;busy=true;try{const results=await Promise.allSettled(["/api/exchanges?unread=true","/api/profile-inbox?count=true"].map(async url=>{const r=await fetch(url,{cache:"no-store",signal:controller.signal});if(!r.ok)throw Error();return r.json();}));let total=0;results.forEach((r,i)=>{if(r.status==="fulfilled")total+=i===0?r.value.total:r.value.unread;});if(live)setCount(total);}catch{}finally{busy=false;}};void refresh();const timer=setInterval(()=>void refresh(),60000);window.addEventListener("focus",refresh);window.addEventListener("exchanges-updated",refresh);return()=>{live=false;controller.abort();clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("exchanges-updated",refresh);};},[]);
 return <a className="button button-outline small-button" href="/exchanges?unread=true" aria-label={(fr?"Échanges non lus : ":"Unread exchanges: ")+count}><MessagesSquare size={17}/><span>{fr?"Échanges":"Exchanges"}</span>{count>0&&<strong className="exchange-count">{count}</strong>}</a>;
}
