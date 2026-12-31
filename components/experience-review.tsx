"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, CircleAlert, Lightbulb } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { AiConfirmationNotice } from "@/components/ai-confirmation-notice";
import { usePreferences } from "@/components/preferences";
import { requestAI } from "@/lib/ai/client";
import { experienceReviewSchema, type ExperienceReview } from "@/lib/ai/schemas";
import type { Experience } from "@/lib/career/types";
import { PointCost } from "@/components/points-wallet";
import { VoiceTextarea } from "@/components/voice-textarea";
import type { VoiceSettings } from "@/lib/voice/settings";

const labels = { well_detailed: "Well detailed", needs_detail: "Needs clarification", too_general: "Too general" };

export function ExperienceReviewDialog({ item, onClose, onApply, voice, ownerId }: {
  voice: VoiceSettings; ownerId?: string;
  item: Experience; onClose: () => void; onApply: (description: string) => string | null;
}) {
  const { t, locale } = usePreferences();
  const { role, company, location, startDate, endDate, current, skills, notes } = item;
  const [review, setReview] = useState<ExperienceReview | null>(null);
  const [draft, setDraft] = useState(item.description);
  const [clarifications, setClarifications] = useState("");
  const [reviewedClarifications, setReviewedClarifications] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  const analyze = useCallback(async (description: string, answers: string) => {
    controller.current?.abort();
    const active = new AbortController();
    controller.current = active;
    setBusy(true); setError("");
    try {
      const result = await requestAI({
        task: "review_experience", language: locale,
        context: JSON.stringify({ experience: { role, company, location, startDate, endDate, current, description, skills: skills ?? [], notes: notes ?? "" }, clarifications: answers }),
      }, active.signal);
      if (active.signal.aborted) return;
      const next = experienceReviewSchema.parse(JSON.parse(result.text));
      setReview(next); setDraft(next.description); setReviewedClarifications(answers);
    } catch (reason) {
      if (!active.signal.aborted) setError(reason instanceof Error ? reason.message : "AI returned an unusable response. Please try again.");
    } finally { if (!active.signal.aborted) setBusy(false); }
  }, [role, company, location, startDate, endDate, current, skills, notes, locale]);
  useEffect(() => {
    return () => { controller.current?.abort(); };
  }, []);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (draft !== item.description || clarifications.trim()) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft, item.description, clarifications]);
  function close() {
    if ((clarifications.trim() || (review && draft !== review.description)) && !window.confirm(t("Discard your changes to this item?"))) return;
    controller.current?.abort(); onClose();
  }
  return <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
    <DialogContent className="experience-review-dialog" closeLabel={t("Close")}>
      <DialogHeader><DialogTitle>{t("Review with AI")} · {item.role || t("Untitled role")}</DialogTitle><DialogDescription>{t("Review the wording, not the value of your career. Your experience changes only when you apply the proposal.")}</DialogDescription></DialogHeader>
      <p role="status" aria-atomic="true">{busy ? t("Reviewing the experience…") : ""}</p>
      {!review && !busy && !error && <button className="button button-primary" onClick={() => void analyze(item.description, "")}>{t("Review with AI")}<PointCost action="review_experience" /></button>}
      {error && <div className="inline-error" role="alert">{t(error)} <button className="button button-outline small-button" disabled={busy} onClick={() => void analyze(draft, clarifications)}>{t("Retry")}</button></div>}
      {review && <>
        <AiConfirmationNotice points={review.questions} />
        <section className={"review-assessment review-tone-" + review.assessment}>
          <p className="review-caption"><em>{t("Assessment of the wording")}</em></p>
          <h3 className={"review-assessment-badge review-assessment-" + review.assessment}>
            {review.assessment === "well_detailed" ? <CheckCircle2 size={17} aria-hidden="true" /> : <CircleAlert size={17} aria-hidden="true" />}
            {t(labels[review.assessment])}
          </h3>
          <p className="review-explanation">{review.explanation}</p>
        </section>
        <div className="review-feedback-grid">
          {review.strengths.length > 0 && <section className="review-feedback review-feedback-strengths"><h4><CheckCircle2 size={16} aria-hidden="true" />{t("What works well")}</h4><ul>{review.strengths.map((text, i) => <li key={i}>{text}</li>)}</ul></section>}
          {review.improvements.length > 0 && <section className="review-feedback review-feedback-improvements"><h4><Lightbulb size={16} aria-hidden="true" />{t("Suggested improvements")}</h4><ul>{review.improvements.map((text, i) => <li key={i}>{text}</li>)}</ul></section>}
        </div>
        <div className="experience-review-compare">
          <section><h3>{t("Current description")}</h3><p className="voice-original">{item.description || t("Not mentioned")}</p></section>
          <VoiceTextarea label={t("Editable proposal")} disabled={busy} rows={10} maxLength={6000} value={draft} onChange={setDraft} settings={voice} recoveryOwner={ownerId}/>
        </div>
        {draft === item.description && <p>{t("The proposed description matches your current text. You can keep it as it is.")}</p>}
        <details className="review-clarifications"><summary>{t("Add details to improve the proposal (optional)")}</summary>
          <VoiceTextarea label={t("Your clarifications")} disabled={busy} rows={4} maxLength={4000} value={clarifications} onChange={setClarifications} settings={voice} recoveryOwner={ownerId}/>
          <button className="button button-outline" disabled={busy || !clarifications.trim()} onClick={() => void analyze(draft, clarifications)}>{t("Update the proposal")}<PointCost action="review_experience" /></button>
        </details>
      </>}
      {clarifications.trim() !== reviewedClarifications.trim() && <p role="status">{t("Update the proposal to include your latest clarifications.")}</p>}
      <DialogFooter className="form-actions">
        <button className="button button-quiet" onClick={close}>{t("Keep current text")}</button>
        <button className="button button-primary" disabled={busy || !review || !draft.trim() || draft === item.description || clarifications.trim() !== reviewedClarifications.trim()} onClick={() => {
          const problem = onApply(draft);
          if (problem) setError(problem); else onClose();
        }}>{t("Apply proposal")}</button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
