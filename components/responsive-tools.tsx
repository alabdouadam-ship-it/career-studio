"use client";
import { useState, useSyncExternalStore, type ReactNode } from "react";
const query = "(min-width: 721px)";
function subscribe(notify: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
/** Native disclosure on mobile, fully accessible expanded actions on desktop. */
export function ResponsiveTools({ className, label, children }: { className: string; label: string; children: ReactNode }) {
  const desktop = useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
  const [expanded, setExpanded] = useState(false);
  return <details className={className} open={desktop || expanded} onToggle={event => { if (!desktop) setExpanded(event.currentTarget.open); }}><summary>{label}</summary>{children}</details>;
}
