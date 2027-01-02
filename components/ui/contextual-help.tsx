"use client";
import { useEffect, useRef, useState } from "react";
import { HelpCircle, X } from "lucide-react";
import { usePreferences } from "@/components/preferences";

export function ContextualHelp({
  title,
  body,
  align = "end",
}: {
  title: string;
  body: string;
  align?: "start" | "end";
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onClickOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [open]);

  return (
    <div className="contextual-help-wrap" ref={rootRef}>
      <button
        type="button"
        className="doc-lib-help-btn"
        aria-expanded={open}
        aria-label={fr ? `Aide : ${title}` : `Help: ${title}`}
        title={title}
        onClick={() => setOpen((v) => !v)}
      >
        <HelpCircle size={16} aria-hidden="true" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={title}
          className={"contextual-help-popover is-align-" + align}
        >
          <div className="contextual-help-head">
            <strong>{title}</strong>
            <button
              type="button"
              className="contextual-help-close"
              aria-label={fr ? "Fermer l’aide" : "Close help"}
              onClick={() => setOpen(false)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <p>{body}</p>
        </div>
      )}
    </div>
  );
}
