"use client";
import { usePreferences } from "@/components/preferences";
import { nextApplicationAction, formatTrackerDate, localToday, type Tracker } from "@/lib/career/tracker";
export function ApplicationNextAction({ tracker, hasDocuments, verdict, onDocuments, onTracker, onInterview, busy }: { tracker?: Tracker; hasDocuments: boolean; verdict?: "apply" | "prepare_then_apply" | "not_recommended"; onDocuments: () => void; onTracker: () => void; onInterview: () => void; busy?: boolean }) {
  const { t, locale } = usePreferences();
  const action = nextApplicationAction(tracker, hasDocuments, verdict);
  return <div className="application-next-action"><div><strong>{t(action.custom ? "Next action" : "Suggested next step")}</strong><p>{action.custom ? action.label : t(action.label)}{action.date && <> · {formatTrackerDate(action.date, locale)}{action.date < localToday() && <span className="inline-error"> · {t("Overdue")}</span>}</>}</p></div><button type="button" className="button button-outline small-button" disabled={busy} onClick={action.target === "documents" ? onDocuments : action.target === "interview" ? onInterview : onTracker}>{t(action.target === "documents" ? "Review CV" : action.target === "interview" ? "Prepare for the interview" : "Application tracker")}</button>{action.target !== "interview" && verdict !== "not_recommended" && <button type="button" className="button button-quiet small-button" disabled={busy} onClick={onInterview}>{t("Prepare for the interview")}</button>}</div>;
}
