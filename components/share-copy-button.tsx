"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy, LoaderCircle } from "lucide-react";
import { usePreferences } from "@/components/preferences";

export function ShareCopyButton({ token, path = "/cv/" }: { token: string; path?: "/cv/" | "/p/" }) {
  const { t } = usePreferences();
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (timer.current) clearTimeout(timer.current); }; }, []);
  async function copy() {
    if (timer.current) clearTimeout(timer.current);
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(window.location.origin + path + token);
      if (!mounted.current) return;
      setStatus("copied");
      timer.current = setTimeout(() => setStatus("idle"), 3500);
    } catch { if (mounted.current) setStatus("error"); }
  }
  return <div className="share-copy-control">
    <button type="button" className={"button button-outline share-copy-button" + (status === "copied" ? " is-copied" : "")} disabled={status === "copying"} aria-busy={status === "copying"} onClick={() => void copy()}>
      {status === "copied" ? <Check size={17} aria-hidden="true"/> : status === "copying" ? <LoaderCircle size={17} className="spin" aria-hidden="true"/> : <Copy size={17} aria-hidden="true"/>}
      {t(status === "copied" ? "Link copied." : status === "copying" ? "Copying…" : "Copy link")}
    </button>
    <span role="status" aria-live="polite" aria-atomic="true" className={status === "error" ? "inline-error" : "visually-hidden"}>{status === "copied" ? t("Link copied.") : status === "error" ? t("Select and copy the link above.") : ""}</span>
  </div>;
}
