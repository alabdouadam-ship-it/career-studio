"use client";
import { useEffect, useRef } from "react";

/**
 * Fires at most one visible "view" and one "pdf" click per page load for a shared document link.
 */
export function SharedCvBeacon({ ticket }: { ticket: string | null }) {
  const sentRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!ticket) return;

    function send(event: "view" | "pdf") {
      if (sentRef.current.has(event)) return;
      sentRef.current.add(event);
      try {
        void fetch("/api/shared-cv-audience", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticket, event }),
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Silent failure by design.
      }
    }

    function maybeSendView() {
      if (document.visibilityState === "visible") send("view");
    }

    maybeSendView();
    document.addEventListener("visibilitychange", maybeSendView);

    function onClick(e: MouseEvent) {
      const target = e.target instanceof Element ? e.target.closest("[data-shared-cv-event]") : null;
      const ev = target?.getAttribute("data-shared-cv-event");
      if (ev === "pdf") send("pdf");
    }
    document.addEventListener("click", onClick, { passive: true });
    return () => {
      document.removeEventListener("visibilitychange", maybeSendView);
      document.removeEventListener("click", onClick);
    };
  }, [ticket]);

  return null;
}
