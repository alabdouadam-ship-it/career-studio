"use client";
import {useEffect} from "react";
import type {AnalyticsEvent} from "@/lib/showcase-analytics";
export function ShowcaseAudienceRecorder({token}:{token:string}){
 useEffect(()=>{
  if(navigator.doNotTrack==="1")return;
  let tickets:Partial<Record<AnalyticsEvent,string>>={};let disposed=false;let loading=false;const sent=new Set<string>();
  const send=(event:string)=>{const ticket=tickets[event as AnalyticsEvent];if(!ticket||sent.has(event))return;sent.add(event);void fetch("/api/showcase-audience",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ticket}),keepalive:true}).catch(()=>{});};
  const visible=()=>{if(document.visibilityState!=="visible")return;if(loading){send("view");return;}loading=true;void fetch("/api/showcase-audience",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token})}).then(async r=>{if(r.status===200&&!disposed){tickets=(await r.json()).tickets??{};if(document.visibilityState==="visible")send("view");}}).catch(()=>{});};
  const click=(event:MouseEvent)=>{const target=event.target;if(!(target instanceof Element))return;const control=target.closest<HTMLElement>("[data-showcase-event]");if(control&&!control.hasAttribute("disabled")&&control.closest(".public-publication"))send(control.dataset.showcaseEvent??"");};
  visible();document.addEventListener("visibilitychange",visible);document.addEventListener("click",click);
  return()=>{disposed=true;document.removeEventListener("visibilitychange",visible);document.removeEventListener("click",click);};
 },[token]);return null;
}
