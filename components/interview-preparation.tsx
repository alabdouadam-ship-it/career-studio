"use client";
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { usePreferences } from "@/components/preferences";
import { useConfirmAction } from "@/components/confirm-action";
import { requestAI } from "@/lib/ai/client";
import { PointCost } from "@/components/points-wallet";
import { interviewPreparationSchema, type InterviewPreparation } from "@/lib/ai/schemas";
import { careerFacts } from "@/lib/career/facts";
import type { CareerData } from "@/lib/career/types";
import { applicationLabel, type Application } from "@/lib/career/applications";
import { trackerFormInput, type Tracker } from "@/lib/career/tracker";
import { saveTracker } from "@/app/actions/tracker";

export function InterviewPreparationDialog({
  application,
  data,
  tracker,
  onSaved,
  onClose,
}: {
  application: Application;
  data: CareerData;
  tracker: Tracker;
  onSaved: (tracker: Tracker) => void;
  onClose: () => void;
}) {
  const { t, locale } = usePreferences();
  const fr = locale === "fr";
  const { confirm, confirmation } = useConfirmAction();
  const [draft, setDraft] = useState("");
  const [structured, setStructured] = useState<InterviewPreparation | null>(null);
  const [viewMode, setViewMode] = useState<"structured" | "edit">("structured");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const saveLock = useRef(false);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (draft && !saved) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft, saved]);

  async function close() {
    if (saving) return;
    if (
      draft &&
      !saved &&
      !(await confirm({
        title: t("Close interview preparation"),
        description: t("Your unsaved preparation will be lost. Save it in the tracking notes first if you want to keep it."),
        action: t("Close"),
        destructive: true,
      }))
    )
      return;
    controller.current?.abort();
    onClose();
  }

  async function generate() {
    if (controller.current) return;
    if (
      draft &&
      !saved &&
      !(await confirm({
        title: t("Generate again"),
        description: t("Replace this unsaved preparation with a new suggestion?"),
        action: t("Generate again"),
      }))
    )
      return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    try {
      const matchAnalysis = application.matchReport
        ? {
            score: application.matchReport.score,
            verdict: application.matchReport.verdict,
            strengths: application.matchReport.strengths,
            gaps: application.matchReport.gaps,
            checks: application.matchReport.checks,
          }
        : undefined;
      const result = await requestAI(
        {
          task: "prepare_interview",
          context: JSON.stringify({
            ...careerFacts(data),
            jobTitle: application.jobTitle,
            company: application.company,
            jobOffer: application.jobOffer,
            ...(matchAnalysis ? { matchAnalysis } : {}),
          }),
          language: locale,
        },
        abort.signal,
      );
      if (abort.signal.aborted) return;
      const parsed = interviewPreparationSchema.parse(JSON.parse(result.text));
      setStructured(parsed);
      setViewMode("structured");
      setDraft(
        [
          t("Suggested introduction"),
          parsed.introduction,
          t("Questions to practice"),
          ...parsed.questions.map(
            (q, i) =>
              `${i + 1}. ${q.question}\n${t("Profile evidence")}: ${q.evidence || t("No supporting detail in the profile")}\n${t("Answer guidance")}: ${q.guidance}`,
          ),
          t("Questions for the recruiter"),
          ...parsed.askRecruiter.map((q) => "• " + q),
          t("Information to confirm"),
          ...parsed.confirmations.map((q) => "• " + q),
        ].join("\n\n"),
      );
      setSaved(false);
    } catch (err) {
      if (!abort.signal.aborted)
        setError(err instanceof Error ? err.message : t("AI could not complete this request. Please try again."));
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setBusy(false);
      }
    }
  }

  async function save() {
    if (saveLock.current || !draft.trim() || saved) return;
    const notes = [
      tracker.notes,
      `${t("Interview preparation")} — ${new Date().toLocaleDateString(locale)}\n${draft.trim()}`,
    ]
      .filter(Boolean)
      .join("\n\n");
    if (notes.length > 10000) {
      setError(t("These notes exceed 10,000 characters. Shorten the preparation or your existing tracking notes."));
      return;
    }
    saveLock.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await saveTracker(
        trackerFormInput(tracker, { kind: "notes", notes, reminder: tracker.reminder ?? null }),
      );
      if (!result.ok) {
        setError(t(result.error));
        return;
      }
      onSaved(result.tracker);
      setSaved(true);
    } catch {
      setError(t("The tracker could not be saved. Your draft is still open."));
    } finally {
      setSaving(false);
      saveLock.current = false;
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void close();
      }}
    >
      <DialogContent
        className="record-dialog interview-preparation-dialog"
        closeLabel={t("Close")}
        showCloseButton={!saving}
      >
        <DialogHeader>
          <DialogTitle>{t("Interview preparation")}</DialogTitle>
          <DialogDescription>{applicationLabel(application)}</DialogDescription>
        </DialogHeader>
        <p>
          {t(
            "Practice with your real experience and this offer. Suggested questions are not predictions; confirm every fact before using an answer.",
          )}
        </p>
        {application.matchReport && (
          <p className="field-help">
            {fr
              ? `Inclut les points forts et écarts de votre analyse d’adéquation (${application.matchReport.score}/100) pour cibler les questions.`
              : `Uses the strengths and gaps from your fit analysis (${application.matchReport.score}/100) to focus your preparation.`}
          </p>
        )}
        {!application.jobOffer.trim() && (
          <p className="field-help">{t("The full offer is missing. Add it in the dossier for more precise preparation.")}</p>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
          <button
            type="button"
            className="button button-outline"
            disabled={busy || saving}
            onClick={() => void generate()}
          >
            {t(busy ? "Preparing…" : draft ? "Generate again" : "Prepare with AI")}
            <PointCost action="prepare_interview" />
          </button>

          {structured && (
            <div className="studio-mode-switch" role="group" aria-label={fr ? "Affichage" : "View mode"}>
              <button
                type="button"
                className={"studio-mode-btn" + (viewMode === "structured" ? " is-active" : "")}
                aria-pressed={viewMode === "structured"}
                onClick={() => setViewMode("structured")}
              >
                {fr ? "Vue structurée" : "Structured view"}
              </button>
              <button
                type="button"
                className={"studio-mode-btn" + (viewMode === "edit" ? " is-active" : "")}
                aria-pressed={viewMode === "edit"}
                onClick={() => setViewMode("edit")}
              >
                {fr ? "Modifier le texte" : "Edit text"}
              </button>
            </div>
          )}
        </div>

        {structured && viewMode === "structured" ? (
          <div className="interview-structured-view">
            <section className="interview-section-card">
              <h3>{t("Suggested introduction")}</h3>
              <p>{structured.introduction}</p>
            </section>

            <section className="interview-section-card">
              <h3>{t("Questions to practice")}</h3>
              <div className="interview-q-list">
                {structured.questions.map((q, idx) => (
                  <details key={idx} className="interview-q-item" open={idx < 2}>
                    <summary>
                      <strong>
                        {idx + 1}. {q.question}
                      </strong>
                    </summary>
                    <div className="interview-q-body">
                      <p>
                        <strong>{t("Profile evidence")} :</strong>{" "}
                        {q.evidence || t("No supporting detail in the profile")}
                      </p>
                      <p>
                        <strong>{t("Answer guidance")} :</strong> {q.guidance}
                      </p>
                    </div>
                  </details>
                ))}
              </div>
            </section>

            {structured.askRecruiter.length > 0 && (
              <section className="interview-section-card">
                <h3>{t("Questions for the recruiter")}</h3>
                <ul>
                  {structured.askRecruiter.map((q, idx) => (
                    <li key={idx}>{q}</li>
                  ))}
                </ul>
              </section>
            )}

            {structured.confirmations.length > 0 && (
              <section className="interview-section-card is-warn">
                <h3>{t("Information to confirm")}</h3>
                <ul>
                  {structured.confirmations.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : (
          <label className="form-field">
            <span>{t("My interview preparation")}</span>
            <textarea
              rows={18}
              value={draft}
              disabled={busy || saving}
              onChange={(e) => {
                setDraft(e.target.value);
                setSaved(false);
              }}
              placeholder={t("Write your preparation here or generate a suggestion with AI.")}
            />
          </label>
        )}

        <p className="field-help">
          {t("Saving adds this text to the existing tracking notes. Your status and reminder stay unchanged.")}
        </p>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        {saved && <p role="status">{t("Preparation saved in tracking notes.")}</p>}
        <div className="form-actions">
          <button className="button button-quiet" disabled={saving} onClick={() => void close()}>
            {t("Close")}
          </button>
          <button
            className="button button-primary"
            disabled={busy || saving || saved || !draft.trim()}
            onClick={() => void save()}
          >
            {t(saving ? "Saving…" : "Save in tracking notes")}
          </button>
        </div>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}
