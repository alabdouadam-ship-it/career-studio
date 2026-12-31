"use client";
import { History, RotateCcw, Trash2 } from "lucide-react";
import { usePreferences } from "@/components/preferences";

export type RecoveredItem = {
  id: string;
  /** e.g. "Profile changes not saved: 3" (English source, translated here unless already built). */
  title: string;
  /** Short content summary (already translated). */
  detail: string;
  /** Optional short content preview (char count, differing skills, or snippet). */
  preview?: string;
  updatedAt: number;
};

// "Interrupted work was found": work that a closed or crashed page could not
// save. Each item can be resumed (saved again, or reopened) or deleted.
export function RecoveredWork({ items, busy, onResume, onDiscard }: {
  items: RecoveredItem[];
  busy: boolean;
  onResume: (id: string) => void;
  onDiscard: (id: string) => void;
}) {
  const { t, locale } = usePreferences();
  if (!items.length) return null;
  const when = (time: number) => new Date(time).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <section className="recovered-work" aria-labelledby="recovered-work-title" role="region">
      <h2 id="recovered-work-title"><History size={17} aria-hidden="true" /> {t("Interrupted work was found")}</h2>
      <p>{t("This work was not saved before the page closed. It is kept in this browser for seven days. Resume it to save it now, or delete it.")}</p>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <span>
              <strong>{item.title}</strong>
              <small>{[item.detail, t("Interrupted on ") + when(item.updatedAt)].filter(Boolean).join(" · ")}</small>
              {item.preview && <small className="recovered-work-preview">{item.preview}</small>}
            </span>
            <span className="recovered-work-actions">
              <button className="button button-primary small-button" disabled={busy} onClick={() => onResume(item.id)} type="button"><RotateCcw size={14} /> {t("Resume")}</button>
              <button className="button button-quiet small-button" disabled={busy} onClick={() => onDiscard(item.id)} type="button"><Trash2 size={14} /> {t("Delete")}</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
