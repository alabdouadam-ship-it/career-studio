"use client";
import { CalendarDownload } from "./calendar-download";
import { useEffect, useState } from "react";
import { usePreferences } from "@/components/preferences";
import { localToday, reminderTiming, type Tracker } from "@/lib/career/tracker";
import { applicationLabel, type ApplicationSummary } from "@/lib/career/applications";

const labels = { overdue: "Overdue", today: "Today", upcoming: "Upcoming", done: "Completed" };
export function ApplicationReminders({ trackers, applications, onOpen, busy }: { trackers: Record<string, Tracker>; applications: ApplicationSummary[]; onOpen: (id: string) => void; busy: boolean }) {
  const { t, locale } = usePreferences();
  const [today, setToday] = useState(localToday);
  const [filter, setFilter] = useState("pending");
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const refresh = () => setToday(localToday());
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, []);
  const items = applications.flatMap((app) => {
    const reminder = trackers[app.id]?.reminder;
    return reminder ? [{ app, reminder, timing: reminderTiming(reminder, today) }] : [];
  }).sort((a, b) => a.reminder.date.localeCompare(b.reminder.date) || applicationLabel(a.app).localeCompare(applicationLabel(b.app)));
  const visible = items.filter((item) => filter === "pending" ? !item.reminder.done : item.timing === filter);
  const content = <section className="panel application-reminders">
    <div className="reminder-heading"><h2>{t("Application reminders")}</h2><label><span className="visually-hidden">{t("Filter reminders")}</span><select value={filter} onChange={(event) => { setFilter(event.target.value); setExpanded(false); }}><option value="pending">{t("Pending actions")}</option>{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{t(label)} ({items.filter((item) => item.timing === key).length})</option>)}</select></label></div>
    {visible.length === 0 && <p>{t(items.length ? "No reminders in this view." : "Add a next action and a date from an application’s tracker.")}</p>}
    <ul className="reminder-list">{(expanded ? visible : visible.slice(0, 5)).map(({ app, reminder, timing }) => <li key={app.id}>
      <div><span className={"reminder-badge reminder-" + timing}>{t(labels[timing])}</span> <time dateTime={reminder.date}>{new Date(reminder.date + "T12:00:00").toLocaleDateString(locale)}</time><strong>{reminder.action}</strong><span>{applicationLabel(app) || t("Untitled application")}</span></div>
      {!reminder.done && <CalendarDownload id={"reminder-"+app.id} title={reminder.action+" · "+applicationLabel(app)} start={reminder.date} day/>}
      <button className="button button-outline small-button" disabled={busy} onClick={() => onOpen(app.id)}>{t("Manage reminder")}</button>
    </li>)}</ul>
    {visible.length > 5 && <button className="button button-quiet" onClick={() => setExpanded(!expanded)}>{t(expanded ? "Show less" : "Show all reminders")}</button>}
    <p className="field-help">{t("Reminders appear in this application. No email or push notification is sent.")}</p>
  </section>;
  return items.some(item => !item.reminder.done) ? content : <details className="reminders-compact"><summary>{t("Application reminders")} — {t("No pending reminders")}</summary>{content}</details>;
}
