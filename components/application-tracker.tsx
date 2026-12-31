"use client";

import {VoiceTextarea} from "./voice-textarea";
import {VOICE_DISABLED,type VoiceSettings} from "@/lib/voice/settings";
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { usePreferences } from "@/components/preferences";
import { loadTrackers, saveTracker } from "@/app/actions/tracker";
import { APPLICATION_STATUSES, STATUS_LABELS, emptyTracker, localToday, formatTrackerDate, trackerFormInput, type Tracker, type TrackerEvent, type ApplicationStatus } from "@/lib/career/tracker";

export function ApplicationTracker({ initial, title, onSaved, onClose, voice=VOICE_DISABLED, recoveryOwner }: { voice?:VoiceSettings; recoveryOwner?:string; initial: Tracker; title: string; onSaved: (tracker: Tracker) => void; onClose: () => void }) {
  const { t, locale } = usePreferences();
  const [tracker, setTracker] = useState(initial);
  const [action, setAction] = useState(initial.reminder?.action ?? "");
  const [reminderDate, setReminderDate] = useState(initial.reminder?.date ?? "");
  const [done, setDone] = useState(initial.reminder?.done ?? false);
  const [notes, setNotes] = useState(initial.notes);
  const [status, setStatus] = useState<ApplicationStatus>(initial.status);
  const [date, setDate] = useState(localToday);
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState<TrackerEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [savedScope, setSavedScope] = useState(false);
  const notesDirty = action !== (tracker.reminder?.action ?? "") || reminderDate !== (tracker.reminder?.date ?? "") || done !== (tracker.reminder?.done ?? false) || notes !== tracker.notes;
  const eventDirty = note !== (editing?.note ?? "") || status !== (editing?.status ?? tracker.status) || date !== (editing?.date ?? localToday());
  const dirty = notesDirty || eventDirty;
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty || busy) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);
  function close() {
    if (!busy && (!dirty || window.confirm(t("Discard unsaved tracker changes?")))) onClose();
  }
  async function persist(withEvent: boolean) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true); setError(""); setSaved(false);
    try {
      const result = await saveTracker(trackerFormInput(tracker, withEvent
        ? { kind: "event", event: { id: editing?.id ?? crypto.randomUUID(), status, date, note }, edit: Boolean(editing) }
        : { kind: "notes", notes, reminder: action.trim() || reminderDate ? { action, date: reminderDate, done } : null }));
      if (!result.ok) { setError(result.error); return; }
      if (!withEvent) { setAction(result.tracker.reminder?.action ?? ""); setReminderDate(result.tracker.reminder?.date ?? ""); setDone(result.tracker.reminder?.done ?? false); setNotes(result.tracker.notes); }
      setTracker(result.tracker); onSaved(result.tracker); setSavedScope(withEvent); setSaved(true);
      if (withEvent) { setEditing(null); setNote(""); setDate(localToday()); setStatus(result.tracker.status); }
    } catch { setError("The tracker could not be saved. Your draft is still open."); }
    finally { saving.current = false; setBusy(false); }
  }
  async function reload() {
    if (dirty && !window.confirm(t("Discard unsaved tracker changes?"))) return;
    setBusy(true);
    try {
      const result = await loadTrackers();
      if (!result.ok) { setError(result.error); return; }
      const next = result.trackers.find((item) => item.application_id === tracker.application_id) ?? emptyTracker(tracker.application_id);
      setAction(next.reminder?.action ?? ""); setReminderDate(next.reminder?.date ?? ""); setDone(next.reminder?.done ?? false);
      setTracker(next); onSaved(next); setNotes(next.notes); setStatus(next.status); setEditing(null); setDate(localToday()); setNote(""); setError(""); setSaved(false);
    } catch { setError("Application tracking data could not be read."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
    <DialogContent className="record-dialog tracker-dialog" closeLabel={t("Close")}>
      <DialogHeader><DialogTitle>{t("Application tracker")} · {title}</DialogTitle><DialogDescription>{t("Current status: ") + t(STATUS_LABELS[tracker.status])}</DialogDescription></DialogHeader>
      <p className="field-help">{t("Two independent sections: record a status change below, or save your notes and reminder. Unsaved changes remain visible.")}</p>
      <form className="tracker-scope" aria-label={t("Record a status")} onSubmit={(event) => { event.preventDefault(); void persist(true); }}>
        <fieldset disabled={busy} className="tracker-fields">
          <legend>{t(editing ? "Edit status event" : "Record a status")}</legend>
          <p className="tracker-scope-state">{eventDirty ? t("Unsaved changes in this section") : t("Record a new step when your application progresses.")}</p>
          <div className="form-grid">
            <label className="form-field"><span className="field-label">{t("Status")}</span><select disabled={Boolean(editing)} value={status} onChange={(event) => { setStatus(event.target.value as ApplicationStatus); setSaved(false); }}>{APPLICATION_STATUSES.map((value) => <option key={value} value={value}>{t(STATUS_LABELS[value])}</option>)}</select></label>
            <label className="form-field"><span className="field-label">{t("Date")}</span><input type="date" required value={date} onChange={(event) => { setDate(event.target.value); setSaved(false); }} /></label>
          </div>
          <VoiceTextarea label={t("Event note (optional)")} maxLength={4000} rows={3} value={note} disabled={busy} settings={voice} recoveryOwner={recoveryOwner} onChange={value=>{setNote(value);setSaved(false);}}/>
          <p>{t("The latest recorded event sets the current status. Editing a date does not change the status.")}</p>
          <div className="form-actions tracker-actions"><button className="button button-primary" type="submit">{t(busy ? "Saving…" : editing ? "Save changes" : "Record status")}</button></div>
        </fieldset>
      </form>
      <form className="tracker-scope" aria-label={t("Save notes and reminder")} onSubmit={(event) => { event.preventDefault(); void persist(false); }}>
        <fieldset disabled={busy} className="tracker-fields">
          <legend>{t("Notes and next action")}</legend>
          <p className="tracker-scope-state">{notesDirty ? t("Unsaved changes in this section") : t("No unsaved changes in this section")}</p>
          <VoiceTextarea label={t("Application notes")} maxLength={10000} rows={4} value={notes} disabled={busy} settings={voice} recoveryOwner={recoveryOwner} onChange={value=>{setNotes(value);setSaved(false);}}/>
          <h3>{t("Next action and reminder")}</h3>
          <p className="field-help">{t("Reminders appear in this application. No email or push notification is sent.")}</p>
          <label className="form-field"><span>{t("Next action")}</span><input maxLength={500} value={action} placeholder={t("For example: follow up with the recruiter")} onChange={(event) => { setAction(event.target.value); setSaved(false); }} /></label>
          <label className="form-field"><span>{t("Reminder date")}</span><input type="date" value={reminderDate} onChange={(event) => { setReminderDate(event.target.value); setSaved(false); }} /></label>
          <label><input type="checkbox" disabled={!action.trim() || !reminderDate} checked={done} onChange={(event) => { setDone(event.target.checked); setSaved(false); }} /> {t("Action completed")}</label>
          {(action || reminderDate) && <button className="button button-quiet small-button" type="button" onClick={() => { setAction(""); setReminderDate(""); setDone(false); setSaved(false); }}>{t("Remove reminder (save to apply)")}</button>}
          <button className="button button-outline tracker-save-notes" disabled={!notesDirty} type="submit">{t("Save notes and reminder")}</button>
        </fieldset>
      </form>
      {error && <div role="alert" className="inline-error">{t(error)} <button className="button button-outline" disabled={busy} onClick={() => void reload()}>{t("Reload tracker")}</button></div>}
      <p role="status" aria-atomic="true">{saved ? t(savedScope ? "Status saved." : "Notes and reminder saved.") : ""}{saved && dirty ? " " + t("The other section still has unsaved changes.") : ""}</p>
      <h3 className="tracker-heading">{t("Status history")}</h3>
      {!tracker.events.length && <p>{t("No status events yet. Record your first step above.")}</p>}
      <ol className="tracker-timeline">{[...tracker.events].reverse().map((event) => <li key={event.id}>
        <span><strong>{t(STATUS_LABELS[event.status])}</strong> · <time dateTime={event.date}>{formatTrackerDate(event.date, locale)}</time></span>
        {event.note && <p>{event.note}</p>}
        <button className="button button-outline small-button" disabled={busy} onClick={() => {
          if ((note !== (editing?.note ?? "") || date !== (editing?.date ?? localToday()) || status !== (editing?.status ?? tracker.status)) && !window.confirm(t("Discard unsaved tracker changes?"))) return;
          setEditing(event); setStatus(event.status); setDate(event.date); setNote(event.note); setSaved(false);
        }}>{t("Edit date and note")}</button>
      </li>)}</ol>
      {editing && <button className="button button-outline" disabled={busy} onClick={() => { if (dirty && !window.confirm(t("Discard unsaved tracker changes?"))) return; setEditing(null); setStatus(tracker.status); setDate(localToday()); setNote(""); }}>{t("Record another status")}</button>}
      <div className="tracker-close-bar"><button className="button button-outline" disabled={busy} type="button" onClick={close}>{t("Close")}</button></div>
    </DialogContent>
  </Dialog>;
}
