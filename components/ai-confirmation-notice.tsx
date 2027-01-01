"use client";
import { usePreferences } from "@/components/preferences";

export function AiConfirmationNotice({
  points,
  compact = false,
  onResolve,
}: {
  points?: string[];
  /** When true, collapses the generic disclaimer so confirmation questions and the document start higher on small screens. */
  compact?: boolean;
  /** Optional handler to mark one structured confirmation question as resolved/confirmed. */
  onResolve?: (point: string) => void;
}) {
  const { t, locale } = usePreferences();
  const hasPoints = Boolean(points?.length);
  return (
    <aside className={hasPoints ? "ai-confirmation-notice has-questions" : "ai-confirmation-notice"}>
      {compact ? (
        <details className="ai-confirmation-disclaimer">
          <summary>{locale === "fr" ? "Rappel de relecture IA" : "AI review reminder"}</summary>
          <p>{t("AI may reword your facts, but must not invent skills, responsibilities, results or numbers. Review the proposal before using it.")}</p>
        </details>
      ) : (
        <p>{t("AI may reword your facts, but must not invent skills, responsibilities, results or numbers. Review the proposal before using it.")}</p>
      )}
      {hasPoints && (
        <>
          <strong>{t("Information to confirm")}</strong>
          <ul>
            {points!.map((point, index) => (
              <li key={index} className="ai-confirmation-item">
                <span dir="auto">{point}</span>
                {onResolve && (
                  <button
                    type="button"
                    className="text-button ai-confirmation-resolve"
                    onClick={() => onResolve(point)}
                  >
                    {locale === "fr" ? "Confirmer" : "Resolved"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!compact && <p>{t("Answer only with facts you can confirm. These questions are not established facts.")}</p>}
        </>
      )}
    </aside>
  );
}
