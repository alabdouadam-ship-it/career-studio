"use client";
import { useEffect, useRef } from "react";

/**
 * Fires at most one visible "view" and at most one click per event type (pdf/message/booking)
 * per page load using a short-lived signed server ticket. Never blocks UI or navigation.
 */
export function ShowcaseBeacon({ ticket }: { ticket: string | null }) {
  const sentRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!ticket) return;

    function send(event: "view" | "pdf" | "message" | "booking") {
      if (sentRef.current.has(event)) return;
      sentRef.current.add(event);
      try {
        void fetch("/api/showcase-audience", {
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
      const target = e.target instanceof Element ? e.target.closest("[data-showcase-event]") : null;
      const ev = target?.getAttribute("data-showcase-event");
      if (ev === "pdf" || ev === "message" || ev === "booking") {
        send(ev);
      }
    }
    document.addEventListener("click", onClick, { passive: true });
    return () => {
      document.removeEventListener("visibilitychange", maybeSendView);
      document.removeEventListener("click", onClick);
    };
  }, [ticket]);

  return null;
}
