"use client";
import {useSyncExternalStore} from "react";
import {RequestCenter} from "./request-center";
const subscribe=(notify:()=>void)=>{window.addEventListener("popstate",notify);return()=>window.removeEventListener("popstate",notify);};
export function WorkspaceSupport(){
 const search=useSyncExternalStore(subscribe,()=>window.location.search,()=>null);
 if(search===null)return null;
 const params=new URLSearchParams(search);
 return <RequestCenter embedded initialId={params.get("request")??undefined} pointsRequest={params.get("purpose")==="points"} reportExchange={params.get("purpose")==="report"&&/^[a-f0-9-]{36}$/.test(params.get("exchange")??"")?params.get("exchange")!:undefined}/>;
}
