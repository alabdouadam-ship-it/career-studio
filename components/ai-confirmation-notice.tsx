"use client";
import { usePreferences } from "@/components/preferences";

export function AiConfirmationNotice({
  points,
  compact = false,
  onResolve,
  onJumpToEditor,
  jumpLabel,
}: {
  points?: string[];
  /** When true, collapses the generic disclaimer so confirmation questions and the document start higher on small screens. */
  compact?: boolean;
  /** Optional handler to mark one structured confirmation question as resolved/confirmed. */
  onResolve?: (point: string) => void;
  /** Optional handler to scroll directly from the warning notice to the document editor. */
  onJumpToEditor?: () => void;
  /** Custom label for the jump-to-editor action. */
  jumpLabel?: string;
}) {
  const { t, locale } = usePreferences();
  const hasPoints = Boolean(points?.length);
  return (
    <aside
      data-confirmation-notice="true"
      tabIndex={-1}
      className={hasPoints ? "ai-confirmation-notice has-questions" : "ai-confirmation-notice"}
    >
      <div className="ai-confirmation-head">
        {compact ? (
          <details className="ai-confirmation-disclaimer">
            <summary>{locale === "fr" ? "Rappel de relecture IA" : "AI review reminder"}</summary>
            <p>{t("AI may reword your facts, but must not invent skills, responsibilities, results or numbers. Review the proposal before using it.")}</p>
          </details>
        ) : (
          <p>{t("AI may reword your facts, but must not invent skills, responsibilities, results or numbers. Review the proposal before using it.")}</p>
        )}
        {onJumpToEditor && (
          <button
            type="button"
            className="text-button ai-confirmation-jump"
            onClick={onJumpToEditor}
          >
            {jumpLabel ?? (locale === "fr" ? "Aller au texte" : "Jump to text")}
          </button>
        )}
      </div>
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
                    title={
                      locale === "fr"
                        ? "Ferme uniquement ce rappel de relecture ; ne modifie pas votre profil et ne prouve pas un prérequis."
                        : "Dismisses this review reminder only; does not edit your profile or prove eligibility."
                    }
                    onClick={() => onResolve(point)}
                  >
                    {locale === "fr" ? "Marquer comme relu" : "Mark reviewed"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="ai-confirmation-note">
            {onResolve
              ? locale === "fr"
                ? "Cliquer sur « Marquer comme relu » ferme uniquement ce rappel ; cela ne modifie pas votre profil et ne prouve pas un prérequis."
                : "Clicking “Mark reviewed” only dismisses this reminder; it does not edit your profile or prove eligibility."
              : t("Answer only with facts you can confirm. These questions are not established facts.")}
          </p>
        </>
      )}
    </aside>
  );
}
