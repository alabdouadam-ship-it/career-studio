"use client";
import { useMemo, useRef, useState } from "react";
import { AlertTriangle, Bell, CalendarPlus, Check, Link2, Lock, MapPin, Phone, Video } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { usePreferences } from "@/components/preferences";
import { createOwnerInterview, linkBookingApplication, saveBookingPrivate, updateBookingDetails } from "@/app/actions/calendar";
import {
  findConflictingBooking,
  formatInterviewTitle,
  INTERVIEW_FORMAT_LABELS,
  INTERVIEW_TYPE_LABELS,
  safeHttpsMeetingUrl,
} from "@/lib/calendar/interviews-model";
import { fromLocalInput, type BookingPrivate, type CalendarBooking } from "@/lib/calendar/types";
import { applicationLabel, type ApplicationSummary } from "@/lib/career/applications";

const DURATION_PRESETS = [15, 30, 45, 60, 90] as const;

function defaultDatePart(): string {
  const d = new Date(Date.now() + 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function datePartOf(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return defaultDatePart();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function timePartOf(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "10:00";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function InterviewFormDialog({
  open,
  editingBooking,
  preselectedApplicationId,
  applications,
  existingBookings,
  onSaved,
  onClose,
}: {
  open: boolean;
  editingBooking?: CalendarBooking | null;
  preselectedApplicationId?: string | null;
  applications: ApplicationSummary[];
  existingBookings: CalendarBooking[];
  onSaved: (bookingId: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);

  const isEdit = Boolean(editingBooking);
  const initialApp = useMemo(() => {
    const targetId = editingBooking?.application_id ?? preselectedApplicationId ?? "";
    return applications.find((a) => a.id === targetId) ?? null;
  }, [applications, editingBooking, preselectedApplicationId]);

  const [requestId] = useState(() => editingBooking?.id ?? crypto.randomUUID());
  const [appQuery, setAppQuery] = useState("");
  const [applicationId, setApplicationId] = useState<string>(initialApp?.id ?? "");
  const [company, setCompany] = useState(() => editingBooking?.company ?? initialApp?.company ?? "");
  const [jobTitle, setJobTitle] = useState(() => editingBooking?.job_title ?? initialApp?.jobTitle ?? "");
  const [dateStr, setDateStr] = useState(() => (editingBooking ? datePartOf(editingBooking.starts_at) : defaultDatePart()));
  const [timeStr, setTimeStr] = useState(() => (editingBooking ? timePartOf(editingBooking.starts_at) : "10:00"));
  const [duration, setDuration] = useState<number>(() => {
    if (!editingBooking) return 60;
    const mins = Math.round((Date.parse(editingBooking.ends_at) - Date.parse(editingBooking.starts_at)) / 60_000);
    return mins >= 15 && mins <= 240 ? mins : 60;
  });

  const priv = editingBooking?.private;
  const [interviewType, setInterviewType] = useState<"hr" | "technical" | "manager" | "other">(priv?.interview_type ?? "other");
  const [interviewFormat, setInterviewFormat] = useState<"video" | "phone" | "onsite" | "tbd">(priv?.interview_format ?? "tbd");
  const [meetingUrl, setMeetingUrl] = useState(priv?.meeting_url ?? "");
  const [meetingPhone, setMeetingPhone] = useState(priv?.meeting_phone ?? "");
  const [meetingAddress, setMeetingAddress] = useState(priv?.meeting_address ?? "");
  const [privateNotes, setPrivateNotes] = useState(priv?.private_notes ?? "");
  const [reminder24h, setReminder24h] = useState(priv?.reminder_24h ?? true);
  const [reminder1h, setReminder1h] = useState(priv?.reminder_1h ?? true);

  // Optional contact fields (shared with guest only when tied to an invitation)
  const [person, setPerson] = useState(editingBooking?.person ?? "");
  const [email, setEmail] = useState(editingBooking?.email ?? "");
  const [offerUrl, setOfferUrl] = useState(editingBooking?.offer_url ?? "");
  const [sharedDetails, setSharedDetails] = useState(editingBooking?.details ?? "");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linkRetryState, setLinkRetryState] = useState<{ bookingId: string; appId: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const submitLock = useRef(false);

  const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris" : "Europe/Paris";

  const computedInterval = useMemo(() => {
    try {
      const startIso = fromLocalInput(`${dateStr}T${timeStr}`);
      const endIso = new Date(Date.parse(startIso) + duration * 60_000).toISOString();
      return { startIso, endIso };
    } catch {
      return null;
    }
  }, [dateStr, timeStr, duration]);

  const conflict = useMemo(() => {
    if (!computedInterval || isEdit) return null;
    return findConflictingBooking(existingBookings, computedInterval.startIso, computedInterval.endIso, editingBooking?.id);
  }, [computedInterval, existingBookings, isEdit, editingBooking?.id]);

  const filteredApps = useMemo(() => {
    const q = appQuery.trim().toLocaleLowerCase();
    if (!q) return applications.slice(0, 30);
    return applications
      .filter((a) => `${a.jobTitle} ${a.company} ${a.name}`.toLocaleLowerCase().includes(q))
      .slice(0, 30);
  }, [applications, appQuery]);

  function handleSelectApplication(nextId: string) {
    setDirty(true);
    setApplicationId(nextId);
    if (!nextId) return;
    const found = applications.find((a) => a.id === nextId);
    if (!found) return;
    const hasTyped = Boolean(company.trim() || jobTitle.trim());
    const wouldOverwrite =
      hasTyped &&
      ((found.company && company.trim() && found.company.trim() !== company.trim()) ||
        (found.jobTitle && jobTitle.trim() && found.jobTitle.trim() !== jobTitle.trim()));
    if (
      wouldOverwrite &&
      !window.confirm(
        t(
          "Remplacer l’entreprise et le poste saisis par ceux de la candidature sélectionnée ?",
          "Replace the entered company and role with those from the selected application?",
        ),
      )
    ) {
      return;
    }
    if (found.company?.trim()) setCompany(found.company.trim());
    if (found.jobTitle?.trim()) setJobTitle(found.jobTitle.trim());
  }

  async function retryLinkOnly() {
    if (!linkRetryState || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await linkBookingApplication(linkRetryState.bookingId, linkRetryState.appId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const bid = linkRetryState.bookingId;
      setLinkRetryState(null);
      await onSaved(bid);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || submitLock.current) return;
    setError("");

    if (!company.trim()) {
      setError(t("Indiquez le nom de l’entreprise.", "Please enter the company name."));
      return;
    }
    if (editingBooking?.invitation_id && !person.trim()) {
      setError(t("Le nom du contact est requis pour un rendez-vous issu d’une invitation.", "Contact name is required for an invitation booking."));
      return;
    }
    if (interviewFormat === "video" && meetingUrl.trim() && !safeHttpsMeetingUrl(meetingUrl)) {
      setError(t("Le lien de visioconférence doit commencer par https://.", "The video call link must start with https://."));
      return;
    }

    const privatePayload: Partial<BookingPrivate> = {
      interview_type: interviewType,
      interview_format: interviewFormat,
      meeting_url: interviewFormat === "video" ? meetingUrl.trim() : "",
      meeting_phone: interviewFormat === "phone" ? meetingPhone.trim() : "",
      meeting_address: interviewFormat === "onsite" ? meetingAddress.trim() : "",
      private_notes: privateNotes,
      outcome: editingBooking?.private?.outcome ?? "",
      outcome_notes: editingBooking?.private?.outcome_notes ?? "",
      followup_date: editingBooking?.private?.followup_date ?? null,
      reminder_24h: reminder24h,
      reminder_1h: reminder1h,
      thank_you_draft: editingBooking?.private?.thank_you_draft ?? "",
    };

    submitLock.current = true;
    setBusy(true);
    try {
      if (isEdit && editingBooking) {
        const res = await updateBookingDetails({
          id: editingBooking.id,
          revision: editingBooking.revision,
          person: person.trim(),
          company: company.trim(),
          email: email.trim(),
          job_title: jobTitle.trim(),
          offer_url: offerUrl.trim(),
          details: sharedDetails,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        const privRes = await saveBookingPrivate(editingBooking.id, privatePayload);
        if (!privRes.ok) {
          setError(privRes.error);
          return;
        }
        if ((editingBooking.application_id ?? "") !== applicationId) {
          const linkRes = await linkBookingApplication(editingBooking.id, applicationId || null);
          if (!linkRes.ok) {
            setLinkRetryState({ bookingId: editingBooking.id, appId: applicationId });
            setError(t("Entretien enregistré. Liaison à réessayer.", "Interview saved. Application link failed — retry below."));
            return;
          }
        }
        await onSaved(editingBooking.id);
        onClose();
        return;
      }

      if (!computedInterval) {
        setError(t("Vérifiez la date, l’heure et la durée (heure invalide ou changement d’heure).", "Check the date, time, and duration (invalid or non-existent DST time)."));
        return;
      }

      const res = await createOwnerInterview({
        booking: {
          id: requestId,
          invitation_id: null,
          slot_id: null,
          starts_at: computedInterval.startIso,
          ends_at: computedInterval.endIso,
          person: person.trim(),
          company: company.trim(),
          email: email.trim(),
          job_title: jobTitle.trim(),
          offer_url: offerUrl.trim(),
          details: sharedDetails,
        },
        privateMeta: privatePayload,
        applicationId: applicationId || null,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      if (res.data.linkFailed && applicationId) {
        setLinkRetryState({ bookingId: res.data.bookingId, appId: applicationId });
        setError(t("Entretien enregistré. Liaison à réessayer.", "Interview saved. Application link failed — retry below."));
        await onSaved(res.data.bookingId);
        return;
      }

      await onSaved(res.data.bookingId);
      onClose();
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }

  function handleClose() {
    if (busy) return;
    if (dirty && !linkRetryState && !window.confirm(t("Abandonner les modifications non enregistrées ?", "Discard unsaved changes?"))) {
      return;
    }
    onClose();
  }

  const endSummary =
    computedInterval &&
    new Date(computedInterval.endIso).toLocaleTimeString(fr ? "fr-FR" : "en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose(); }}>
      <DialogContent scrollable className="interview-modal-dialog" closeLabel={t("Fermer", "Close")} showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("Modifier les informations de l’entretien", "Edit interview information") : t("Ajouter un entretien", "Add an interview")}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? t(
                  "Modifiez les informations sans changer l’horaire. Utilisez « Déplacer » pour modifier la date ou l’heure.",
                  "Update details without changing the time. Use “Reschedule” to change the date or time.",
                )
              : t(
                  "Enregistrez directement un entretien convenu — aucune disponibilité ni invitation requise.",
                  "Record an agreed interview directly — no availability slot or invitation required.",
                )}
          </DialogDescription>
        </DialogHeader>

        {linkRetryState ? (
          <div className="interview-link-retry" role="alert">
            <p>
              <strong>{t("Entretien enregistré. Liaison à réessayer.", "Interview saved. Application link failed.")}</strong>
            </p>
            <p className="field-help">
              {t(
                "Votre entretien est bien enregistré. Relancez uniquement la liaison avec votre candidature sans créer de doublon.",
                "Your interview is safely saved. Retry only the application link without creating a duplicate.",
              )}
            </p>
            <div className="interviews-row-actions">
              <button type="button" className="button button-primary" disabled={busy} onClick={() => void retryLinkOnly()}>
                <Link2 size={15} aria-hidden="true" />
                {t("Réessayer la liaison", "Retry link")}
              </button>
              <button type="button" className="button button-outline" disabled={busy} onClick={onClose}>
                {t("Fermer", "Close")}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="interview-form" onChangeCapture={() => setDirty(true)}>
            <fieldset disabled={busy} className="interview-form-fieldset">
              {applications.length > 0 && (
                <div className="interview-app-picker">
                  <label className="form-field">
                    <span>
                      <Link2 size={14} aria-hidden="true" />{" "}
                      {t("Candidature associée (facultatif · privé)", "Linked application (optional · private)")}
                    </span>
                    <input
                      type="search"
                      value={appQuery}
                      onChange={(e) => setAppQuery(e.target.value)}
                      placeholder={t("Rechercher un poste ou une entreprise…", "Search a role or company…")}
                    />
                  </label>
                  <select
                    aria-label={t("Choisir une candidature", "Choose an application")}
                    value={applicationId}
                    onChange={(e) => handleSelectApplication(e.target.value)}
                  >
                    <option value="">{t("Aucune candidature liée", "No linked application")}</option>
                    {filteredApps.map((app) => (
                      <option key={app.id} value={app.id}>
                        {applicationLabel(app) || t("Candidature sans titre", "Untitled application")}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="interview-grid-2">
                <label className="form-field">
                  <span>{t("Entreprise *", "Company *")}</span>
                  <input
                    required
                    maxLength={200}
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder={t("Ex. Société ABC", "e.g. Acme Corp")}
                  />
                </label>
                <label className="form-field">
                  <span>{t("Poste", "Role")}</span>
                  <input
                    maxLength={300}
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder={t("Ex. Développeur Full Stack", "e.g. Full Stack Developer")}
                  />
                </label>
              </div>

              {!isEdit && (
                <div className="interview-time-block">
                  <div className="interview-grid-3">
                    <label className="form-field">
                      <span>{t("Date *", "Date *")}</span>
                      <input type="date" required value={dateStr} onChange={(e) => setDateStr(e.target.value)} />
                    </label>
                    <label className="form-field">
                      <span>{t("Heure *", "Time *")}</span>
                      <input type="time" required value={timeStr} onChange={(e) => setTimeStr(e.target.value)} />
                    </label>
                    <label className="form-field">
                      <span>{t("Durée (min) *", "Duration (min) *")}</span>
                      <input
                        type="number"
                        required
                        min={15}
                        max={240}
                        step={5}
                        value={duration}
                        onChange={(e) => setDuration(Number(e.target.value))}
                      />
                    </label>
                  </div>
                  <div className="interview-pill-row" role="group" aria-label={t("Durées rapides", "Quick durations")}>
                    {DURATION_PRESETS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={"button small-button " + (duration === m ? "button-primary" : "button-outline")}
                        aria-pressed={duration === m}
                        onClick={() => setDuration(m)}
                      >
                        {m} min
                      </button>
                    ))}
                  </div>
                  <p className="field-help">
                    {endSummary
                      ? t(`Fin estimée : ${endSummary} · Fuseau : ${tz}`, `Estimated end: ${endSummary} · Time zone: ${tz}`)
                      : t("Vérifiez la date et l’heure.", "Check the date and time.")}
                  </p>
                  {conflict && (
                    <div className="interview-conflict-warning" role="alert">
                      <AlertTriangle size={16} aria-hidden="true" />
                      <span>
                        {t("Chevauchement détecté avec : ", "Overlaps with: ")}
                        <strong>{formatInterviewTitle(conflict)}</strong> (
                        {new Date(conflict.starts_at).toLocaleTimeString(fr ? "fr-FR" : "en-GB", { hour: "2-digit", minute: "2-digit" })}
                        ). {t("Ajustez l’horaire — vos autres champs restent conservés.", "Adjust the time — your other fields are kept.")}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="interview-grid-2">
                <label className="form-field">
                  <span>{t("Type d’entretien", "Interview type")}</span>
                  <select value={interviewType} onChange={(e) => setInterviewType(e.target.value as typeof interviewType)}>
                    {(["hr", "technical", "manager", "other"] as const).map((k) => (
                      <option key={k} value={k}>
                        {fr ? INTERVIEW_TYPE_LABELS[k].fr : INTERVIEW_TYPE_LABELS[k].en}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="form-field">
                  <span>{t("Format", "Format")}</span>
                  <select value={interviewFormat} onChange={(e) => setInterviewFormat(e.target.value as typeof interviewFormat)}>
                    {(["video", "phone", "onsite", "tbd"] as const).map((k) => (
                      <option key={k} value={k}>
                        {fr ? INTERVIEW_FORMAT_LABELS[k].fr : INTERVIEW_FORMAT_LABELS[k].en}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {interviewFormat === "video" && (
                <label className="form-field">
                  <span>
                    <Video size={14} aria-hidden="true" /> {t("Lien de visioconférence (HTTPS)", "Video meeting link (HTTPS)")}
                  </span>
                  <input
                    type="url"
                    maxLength={1000}
                    value={meetingUrl}
                    onChange={(e) => setMeetingUrl(e.target.value)}
                    placeholder="https://meet.google.com/…"
                  />
                </label>
              )}

              {interviewFormat === "phone" && (
                <label className="form-field">
                  <span>
                    <Phone size={14} aria-hidden="true" /> {t("Numéro de téléphone", "Phone number")}
                  </span>
                  <input
                    type="tel"
                    maxLength={60}
                    value={meetingPhone}
                    onChange={(e) => setMeetingPhone(e.target.value)}
                    placeholder="+33 1 23 45 67 89"
                  />
                </label>
              )}

              {interviewFormat === "onsite" && (
                <label className="form-field">
                  <span>
                    <MapPin size={14} aria-hidden="true" /> {t("Adresse du rendez-vous", "On-site address")}
                  </span>
                  <input
                    type="text"
                    maxLength={500}
                    value={meetingAddress}
                    onChange={(e) => setMeetingAddress(e.target.value)}
                    placeholder={t("Ex. 12 rue de la Paix, Paris", "e.g. 12 High Street, London")}
                  />
                </label>
              )}

              <details className="interview-optional-contact" open={Boolean(editingBooking?.invitation_id)}>
                <summary>
                  {t("+ Contact et informations complémentaires", "+ Contact & additional information")}
                </summary>
                {editingBooking?.invitation_id && (
                  <p className="field-help interview-shared-badge">
                    {t(
                      "Visible par votre contact sur le lien d’invitation.",
                      "Visible to your contact on the invitation link.",
                    )}
                  </p>
                )}
                <div className="interview-grid-2">
                  <label className="form-field">
                    <span>
                      {editingBooking?.invitation_id
                        ? t("Interlocuteur *", "Contact person *")
                        : t("Interlocuteur (facultatif)", "Contact person (optional)")}
                    </span>
                    <input
                      maxLength={200}
                      required={Boolean(editingBooking?.invitation_id)}
                      value={person}
                      onChange={(e) => setPerson(e.target.value)}
                      placeholder={t("Ex. Claire Martin", "e.g. Alex Taylor")}
                    />
                  </label>
                  <label className="form-field">
                    <span>{t("E-mail (facultatif · aucun envoi automatique)", "Email (optional · no auto-invite)")}</span>
                    <input
                      type="email"
                      maxLength={320}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </label>
                </div>
                <label className="form-field">
                  <span>{t("Lien de l’offre (facultatif)", "Job offer link (optional)")}</span>
                  <input maxLength={1000} value={offerUrl} onChange={(e) => setOfferUrl(e.target.value)} />
                </label>
                <label className="form-field">
                  <span>
                    {editingBooking?.invitation_id
                      ? t("Détails partagés avec votre contact", "Details shared with your contact")
                      : t("Informations pratiques", "Practical details")}
                  </span>
                  <textarea rows={2} maxLength={4000} value={sharedDetails} onChange={(e) => setSharedDetails(e.target.value)} />
                </label>
              </details>

              <label className="form-field">
                <span>
                  <Lock size={14} aria-hidden="true" />{" "}
                  {t("Notes privées · visibles uniquement par vous", "Private notes · visible only to you")}
                </span>
                <textarea
                  rows={3}
                  maxLength={8000}
                  value={privateNotes}
                  onChange={(e) => setPrivateNotes(e.target.value)}
                  placeholder={t("Points clés, questions à poser, remarques…", "Key points, questions to ask, reminders…")}
                />
              </label>

              <fieldset className="interview-reminders-box">
                <legend>
                  <Bell size={14} aria-hidden="true" /> {t("Rappels par e-mail", "Email reminders")}
                </legend>
                <label className="interview-check-inline">
                  <input type="checkbox" checked={reminder24h} onChange={(e) => setReminder24h(e.target.checked)} />
                  <span>{t("24 heures avant", "24 hours before")}</span>
                </label>
                <label className="interview-check-inline">
                  <input type="checkbox" checked={reminder1h} onChange={(e) => setReminder1h(e.target.checked)} />
                  <span>{t("1 heure avant", "1 hour before")}</span>
                </label>
              </fieldset>

              {error && <p role="alert" className="inline-error">{error}</p>}

              <div className="interview-form-footer">
                <button type="button" className="button button-outline" disabled={busy} onClick={handleClose}>
                  {t("Annuler", "Cancel")}
                </button>
                <button type="submit" className="button button-primary" disabled={busy}>
                  {isEdit ? <Check size={16} aria-hidden="true" /> : <CalendarPlus size={16} aria-hidden="true" />}
                  {busy ? t("Enregistrement…", "Saving…") : t("Enregistrer l’entretien", "Save interview")}
                </button>
              </div>
            </fieldset>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
