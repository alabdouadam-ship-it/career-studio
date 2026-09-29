"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { usePreferences } from "@/components/preferences";

export function InvitationCopyButton({ token }: { token: string }) {
  const { t } = usePreferences();
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  async function copy() {
    if (timer.current) clearTimeout(timer.current);
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(window.location.origin + "/book/" + token);
      setStatus("copied");
      timer.current = setTimeout(() => setStatus("idle"), 3000);
    } catch { setStatus("error"); }
  }
  return <div className="invitation-copy-control">
    <button type="button" className={"button button-outline invitation-copy-button" + (status === "copied" ? " is-copied" : "")} disabled={status === "copying"} onClick={() => void copy()}>
      {status === "copied" ? <Check aria-hidden="true" size={18} /> : <Copy aria-hidden="true" size={18} />}
      {t(status === "copied" ? "Link copied." : "Copy link")}
    </button>
    <span className={status === "error" ? "inline-error" : "sr-only"} role="status">{status === "copied" ? t("Link copied.") : status === "error" ? t("Select and copy the link above.") : ""}</span>
  </div>;
}
