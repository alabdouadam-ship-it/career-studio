"use client";
import { useEffect, useRef, useState } from "react";
import { CalendarPlus, Check, Copy, Mail, Mic, Sparkles, Square } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { useCalendarClock } from "@/components/use-calendar-clock";
import { PointCost } from "@/components/points-wallet";
import { saveBookingPrivate } from "@/app/actions/calendar";
import { requestAI } from "@/lib/ai/client";
import { buildThankYouDraft, INTERVIEW_OUTCOME_LABELS } from "@/lib/calendar/interviews-model";
import type { BookingPrivate, CalendarBooking } from "@/lib/calendar/types";

type OutcomeValue = BookingPrivate["outcome"];

export function InterviewOutcomePanel({
  booking,
  busy,
  focusIntent = "details",
  onSummaryStateChange,
  onMarkCompleted,
  onReschedule,
  onCancel,
  onAddNextRound,
  onSaved,
}: {
  booking: CalendarBooking;
  busy: boolean;
  focusIntent?: "details" | "outcome" | "followup" | "summary";
  onSummaryStateChange?: (hasSummary: boolean) => void;
  onMarkCompleted: () => Promise<void>;
  onReschedule: () => void;
  onCancel: () => void;
  onAddNextRound: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const { locale } = usePreferences();
  const now = useCalendarClock();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);

  const priv = booking.private;
  const [outcome, setOutcome] = useState<OutcomeValue>(priv?.outcome ?? "");
  const [outcomeNotes, setOutcomeNotes] = useState(priv?.outcome_notes ?? "");
  const [followupDate, setFollowupDate] = useState(priv?.followup_date ?? "");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Voice note state (P1)
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voicePreview, setVoicePreview] = useState("");
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // AI Debrief summary state (P1)
  const [debriefBusy, setDebriefBusy] = useState(false);
  const [debriefResult, setDebriefResult] = useState("");
  const attendanceHeadingRef = useRef<HTMLHeadingElement>(null);
  const outcomeSelectRef = useRef<HTMLSelectElement>(null);
  const followupInputRef = useRef<HTMLInputElement>(null);
  const summaryButtonRef = useRef<HTMLButtonElement>(null);
  const debriefBoxRef = useRef<HTMLDivElement>(null);
  const lastFocusedIntentRef = useRef<string | null>(null);

  // Thank-you draft state (P1)
  const [thankYouOpen, setThankYouOpen] = useState(false);
  const [thankYouText, setThankYouText] = useState(() => {
    if (priv?.thank_you_draft) return priv.thank_you_draft;
    const draft = buildThankYouDraft({
      locale,
      company: booking.company,
      jobTitle: booking.job_title,
      person: booking.person,
    });
    return `${draft.subject}\n\n${draft.body}`;
  });
  const [copiedThankYou, setCopiedThankYou] = useState(false);

  const isEnded = Date.parse(booking.ends_at) <= now;
  const needsAttendanceConfirmation = booking.status === "confirmed" && isEnded;

  useEffect(() => {
    onSummaryStateChange?.(Boolean(debriefResult));
  }, [debriefResult, onSummaryStateChange]);

  useEffect(() => {
    if (focusIntent === "details") {
      lastFocusedIntentRef.current = null;
      return;
    }
    const key = `${booking.id}:${focusIntent}:${needsAttendanceConfirmation ? "attend" : "form"}`;
    if (lastFocusedIntentRef.current === key) return;
    lastFocusedIntentRef.current = key;

    const frame = window.requestAnimationFrame(() => {
      if (needsAttendanceConfirmation) {
        attendanceHeadingRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
        attendanceHeadingRef.current?.focus({ preventScroll: true });
        return;
      }
      if (focusIntent === "followup") {
        followupInputRef.current?.scrollIntoView({ block: "center", behavior: "instant" });
        followupInputRef.current?.focus({ preventScroll: true });
        return;
      }
      if (focusIntent === "summary") {
        const target = debriefBoxRef.current ?? summaryButtonRef.current;
        target?.scrollIntoView({ block: "center", behavior: "instant" });
        target?.focus({ preventScroll: true });
        return;
      }
      outcomeSelectRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
      outcomeSelectRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [booking.id, focusIntent, needsAttendanceConfirmation]);

  async function saveOutcome() {
    if (saving || busy) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      // Automatically clear pending follow-up when a final response outcome is recorded.
      const finalOutcome = ["next_step", "offer", "rejected", "withdrawn"].includes(outcome);
      const nextFollowup = finalOutcome ? null : followupDate || null;
      const res = await saveBookingPrivate(booking.id, {
        interview_type: priv?.interview_type ?? "other",
        interview_format: priv?.interview_format ?? "tbd",
        meeting_url: priv?.meeting_url ?? "",
        meeting_phone: priv?.meeting_phone ?? "",
        meeting_address: priv?.meeting_address ?? "",
        private_notes: priv?.private_notes ?? "",
        outcome,
        outcome_notes: outcomeNotes,
        followup_date: nextFollowup,
        reminder_24h: priv?.reminder_24h ?? true,
        reminder_1h: priv?.reminder_1h ?? true,
        thank_you_draft: thankYouText,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (finalOutcome && followupDate) setFollowupDate("");
      setNotice(t("Résultat et notes privées enregistrés.", "Outcome and private notes saved."));
      await onSaved();
    } finally {
      setSaving(false);
    }
  }

  async function startVoiceNote() {
    setError("");
    setVoicePreview("");
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError(t("Enregistrement vocal indisponible sur ce navigateur. Saisissez vos notes manuellement.", "Voice recording is unavailable in this browser. Type your notes manually."));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (timerRef.current) window.clearInterval(timerRef.current);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) return;
        setTranscribing(true);
        try {
          const form = new FormData();
          form.append("audio", blob, "interview-note.webm");
          form.append("language", locale);
          const r = await fetch("/api/transcribe", { method: "POST", body: form });
          if (!r.ok) {
            setError(t("Transcription indisponible. Saisissez vos notes manuellement.", "Transcription unavailable. Type your notes manually."));
            return;
          }
          const d = await r.json();
          const text = typeof d.text === "string" ? d.text.trim() : "";
          if (text) setVoicePreview(text);
        } catch {
          setError(t("Transcription interrompue. Vos notes existantes sont conservées.", "Transcription interrupted. Your existing notes are kept."));
        } finally {
          setTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      setVoiceSeconds(0);
      setRecording(true);
      recorder.start();
      timerRef.current = window.setInterval(() => setVoiceSeconds((s) => s + 1), 1000);
    } catch {
      setError(
        t(
          "Accès au microphone refusé. Vous pouvez saisir vos notes manuellement ci-dessous.",
          "Microphone permission denied. You can type your notes manually below.",
        ),
      );
    }
  }

  function stopVoiceNote() {
    setRecording(false);
    mediaRecorderRef.current?.stop();
  }

  async function summarizeDebrief() {
    if (debriefBusy || !outcomeNotes.trim()) return;
    setDebriefBusy(true);
    setError("");
    try {
      const res = await requestAI({
        task: "interview_report",
        context: JSON.stringify({
          company: booking.company,
          jobTitle: booking.job_title,
          date: booking.starts_at,
          notes: outcomeNotes,
          instruction:
            "Summarize strictly the facts, questions, next steps, and dates mentioned in the notes. Mark any missing detail as 'À confirmer' (FR) or 'To confirm' (EN). Never invent facts.",
        }),
        language: locale,
      });
      setDebriefResult(res.text.trim());
    } catch {
      setError(t("Résumé IA indisponible. Vos notes d’origine sont conservées.", "AI summary unavailable. Your original notes are preserved."));
    } finally {
      setDebriefBusy(false);
    }
  }

  return (
    <section className="interview-outcome-panel" aria-label={t("Résultat et suivi", "Outcome & follow-up")}>
      {needsAttendanceConfirmation ? (
        <div className="interview-attendance-prompt" role="status">
          <h4 ref={attendanceHeadingRef} tabIndex={-1} style={{ margin: 0 }}>
            {t("L’entretien a-t-il eu lieu ?", "Did the interview take place?")}
          </h4>
          <p className="field-help">
            {t(
              "Confirmez si l’échange s’est déroulé pour enregistrer le résultat et vos notes privées. Le passage de l’heure n’indique ni réussite ni refus.",
              "Confirm whether the interview happened before recording your outcome and private notes. Passing the scheduled time does not imply success or rejection.",
            )}
          </p>
          <div className="interviews-row-actions">
            <button type="button" className="button button-primary small-button" disabled={busy} onClick={() => void onMarkCompleted()}>
              <Check size={14} aria-hidden="true" />
              {t("Oui, terminé", "Yes, completed")}
            </button>
            <button type="button" className="button button-outline small-button" disabled={busy} onClick={onReschedule}>
              {t("Reporté (déplacer)", "Postponed (reschedule)")}
            </button>
            <button type="button" className="button button-quiet small-button" disabled={busy} onClick={onCancel}>
              {t("Annulé", "Cancelled")}
            </button>
          </div>
        </div>
      ) : (
        <>
          <h4>{t("Noter le résultat (privé)", "Record outcome (private)")}</h4>
          <div className="interview-grid-2">
            <label className="form-field">
              <span>{t("Suite du recrutement", "Hiring outcome")}</span>
              <select
                ref={outcomeSelectRef}
                value={outcome}
                disabled={saving || busy}
                onChange={(e) => setOutcome(e.target.value as OutcomeValue)}
              >
                {(["", "waiting", "next_step", "offer", "rejected", "withdrawn"] as const).map((k) => (
                  <option key={k} value={k}>
                    {fr ? INTERVIEW_OUTCOME_LABELS[k].fr : INTERVIEW_OUTCOME_LABELS[k].en}
                  </option>
                ))}
              </select>
            </label>

            <label className="form-field">
              <span>{t("Planifier une relance (facultatif)", "Schedule a follow-up (optional)")}</span>
              <input
                ref={followupInputRef}
                type="date"
                value={followupDate}
                disabled={saving || busy || ["next_step", "offer", "rejected", "withdrawn"].includes(outcome)}
                onChange={(e) => setFollowupDate(e.target.value)}
              />
            </label>
          </div>

          <label className="form-field">
            <span>{t("Notes post-entretien (privées)", "Post-interview notes (private)")}</span>
            <textarea
              rows={4}
              maxLength={8000}
              disabled={saving || busy}
              value={outcomeNotes}
              onChange={(e) => setOutcomeNotes(e.target.value)}
              placeholder={t("Questions posées, ressenti, délais annoncés…", "Questions asked, impressions, expected timeline…")}
            />
          </label>

          <div className="interviews-row-actions">
            <button type="button" className="button button-primary small-button" disabled={saving || busy} onClick={() => void saveOutcome()}>
              <Check size={14} aria-hidden="true" />
              {saving ? t("Enregistrement…", "Saving…") : t("Enregistrer le résultat", "Save outcome")}
            </button>
            <button type="button" className="button button-outline small-button" disabled={busy} onClick={onAddNextRound}>
              <CalendarPlus size={14} aria-hidden="true" />
              {t("Ajouter une autre étape", "Add another round")}
            </button>
          </div>

          {/* P1 Post-interview tools */}
          <div className="interview-p1-tools">
            <div className="interviews-row-actions">
              {!recording ? (
                <button
                  type="button"
                  className="button button-outline small-button"
                  disabled={transcribing || busy}
                  onClick={() => void startVoiceNote()}
                >
                  <Mic size={14} aria-hidden="true" />
                  {t("Enregistrer une note vocale", "Record a voice note")}
                  <PointCost action="transcribe" />
                </button>
              ) : (
                <button type="button" className="button button-danger small-button" onClick={stopVoiceNote}>
                  <Square size={14} aria-hidden="true" />
                  {t(`Arrêter (${voiceSeconds} s)`, `Stop (${voiceSeconds}s)`)}
                </button>
              )}

              <button
                ref={summaryButtonRef}
                type="button"
                className="button button-outline small-button"
                disabled={debriefBusy || !outcomeNotes.trim() || busy}
                onClick={() => void summarizeDebrief()}
              >
                <Sparkles size={14} aria-hidden="true" />
                {debriefBusy ? t("Résumé…", "Summarizing…") : t("Résumer l’entretien", "Summarize interview")}
                <PointCost action="interview_report" />
              </button>

              <button
                type="button"
                className="button button-outline small-button"
                onClick={() => setThankYouOpen((v) => !v)}
              >
                <Mail size={14} aria-hidden="true" />
                {t("Préparer un e-mail de remerciement", "Draft thank-you email")}
              </button>
            </div>

            {transcribing && <p role="status" className="field-help">{t("Transcription en cours…", "Transcribing…")}</p>}

            {voicePreview && (
              <div className="interview-voice-review">
                <label className="form-field">
                  <span>{t("Vérifier la transcription avant ajout :", "Review transcription before adding:")}</span>
                  <textarea rows={3} value={voicePreview} onChange={(e) => setVoicePreview(e.target.value)} />
                </label>
                <div className="interviews-row-actions">
                  <button
                    type="button"
                    className="button button-primary small-button"
                    onClick={() => {
                      setOutcomeNotes((prev) => (prev ? `${prev}\n\n${voicePreview}` : voicePreview));
                      setVoicePreview("");
                    }}
                  >
                    {t("Ajouter aux notes", "Append to notes")}
                  </button>
                  <button type="button" className="button button-outline small-button" onClick={() => setVoicePreview("")}>
                    {t("Ignorer", "Discard")}
                  </button>
                </div>
              </div>
            )}

            {debriefResult && (
              <div ref={debriefBoxRef} tabIndex={-1} className="interview-debrief-box">
                <strong>{t("Synthèse structurée (vos notes d’origine restent intactes)", "Structured summary (original notes kept intact)")}</strong>
                <pre className="interview-debrief-text">{debriefResult}</pre>
              </div>
            )}

            {thankYouOpen && (
              <div className="interview-thankyou-box">
                <p className="field-help">
                  {t(
                    "Modèle personnalisable basé uniquement sur vos informations. Aucun envoi automatique.",
                    "Editable template based strictly on your details. No automatic sending.",
                  )}
                </p>
                <textarea rows={7} value={thankYouText} onChange={(e) => setThankYouText(e.target.value)} />
                <div className="interviews-row-actions">
                  <button
                    type="button"
                    className="button button-outline small-button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(thankYouText);
                        setCopiedThankYou(true);
                        window.setTimeout(() => setCopiedThankYou(false), 2500);
                      } catch {}
                    }}
                  >
                    {copiedThankYou ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    {copiedThankYou ? t("Copié", "Copied") : t("Copier l’e-mail", "Copy email")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {error && <p role="alert" className="inline-error">{error}</p>}
      {notice && <p role="status" className="share-status is-current">{notice}</p>}
    </section>
  );
}
