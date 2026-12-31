"use client";
import { useEffect } from "react";
export function AccountActivity() {
  useEffect(() => {
    let last = 0;
    const update = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 60000) return;
      last = Date.now();
      void fetch("/api/privacy/activity", { method: "POST" }).catch(() => undefined);
    };
    update(); const timer = window.setInterval(update, 60000);
    window.addEventListener("focus", update); document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", update); document.removeEventListener("visibilitychange", update); };
  }, []);
  return null;
}
