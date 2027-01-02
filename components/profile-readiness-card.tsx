"use client";
import { AlertTriangle, ArrowRight, Check, CheckCircle2, Circle } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { computeProfileCompletion, type ProfilePrompt, type PromptSection } from "@/lib/career/completion";
import type { CareerData } from "@/lib/career/types";

export function ProfileReadinessCard({
  workspace,
  onPrompt,
  onNavigateSection,
}: {
  workspace: CareerData;
  onPrompt: (prompt: ProfilePrompt) => void;
  onNavigateSection: (section: PromptSection) => void;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const tx = (a: string, b: string) => (fr ? a : b);
  const summary = computeProfileCompletion(workspace);

  function handleCompleteClick() {
    if (summary.firstMissingPrompt) {
      onPrompt(summary.firstMissingPrompt);
      return;
    }
    const next = summary.items.find((i) => !i.done);
    if (next) onNavigateSection(next.section);
  }

  return (
    <section className="panel prof-readiness-card" aria-label={tx("Progression du profil", "Profile completion")}>
      <div className="prof-readiness-top">
        <div>
          <h2 className="prof-readiness-title">
            {tx(`Votre profil est complété à ${summary.percent} %`, `Your profile is ${summary.percent}% complete`)}
          </h2>
          <p className="field-help" style={{ margin: "2px 0 0" }}>
            {tx(
              `${summary.doneCount} sections essentielles sur ${summary.totalCount} complétées (les rubriques facultatives ne vous pénalisent pas).`,
              `${summary.doneCount} of ${summary.totalCount} essential sections completed (optional sections never reduce your score).`,
            )}
          </p>
        </div>
        {summary.percent < 100 && (
          <button type="button" className="button button-primary small-button" onClick={handleCompleteClick}>
            {tx("Compléter mon profil", "Complete my profile")}
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        className="prof-progress-track"
        role="progressbar"
        aria-valuenow={summary.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={tx("Pourcentage de complétion du profil", "Profile completion percentage")}
      >
        <div className="prof-progress-fill" style={{ width: `${summary.percent}%` }} />
      </div>

      <ul className="prof-checklist">
        {summary.items.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              className={"prof-checklist-item" + (item.done ? " is-done" : "")}
              onClick={() => {
                if (item.prompt) onPrompt(item.prompt);
                else onNavigateSection(item.section);
              }}
            >
              {item.done ? (
                <Check size={15} className="prof-check-ok" aria-hidden="true" />
              ) : (
                <Circle size={15} className="prof-check-pending" aria-hidden="true" />
              )}
              <span>{fr ? item.labelFr : item.labelEn}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className={"prof-ready-box" + (summary.readinessWarnings.length === 0 ? " is-ready" : "")}>
        <strong className="prof-ready-heading">
          {summary.readinessWarnings.length === 0 ? (
            <CheckCircle2 size={15} aria-hidden="true" />
          ) : (
            <AlertTriangle size={15} aria-hidden="true" />
          )}
          <span>{tx("Votre profil est-il prêt pour postuler ?", "Is your profile ready to apply?")}</span>
        </strong>
        {summary.readinessWarnings.length === 0 ? (
          <p className="field-help" style={{ margin: 0 }}>
            {tx(
              "Oui — vos informations essentielles sont cohérentes et prêtes pour générer des CV ciblés.",
              "Yes — your essential information is consistent and ready for tailored CVs.",
            )}
          </p>
        ) : (
          <ul className="prof-warnings-list">
            {summary.readinessWarnings.map((w) => (
              <li key={w.id}>
                <button
                  type="button"
                  className="text-button prof-warning-link"
                  onClick={() =>
                    onPrompt({
                      id: w.id,
                      section: w.section,
                      message: w.en,
                      recordId: w.recordId,
                      field: w.field,
                    })
                  }
                >
                  {fr ? w.fr : w.en}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
