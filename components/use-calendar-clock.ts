"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
const subscribe = () => () => {};
export function useCalendarReady() { return useSyncExternalStore(subscribe, () => true, () => false); }
export function useCalendarClock() {
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const refresh=()=>setNow(Date.now());const timer=window.setInterval(refresh,30000);window.addEventListener("focus",refresh);return()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);};},[]);
  return now;
}
