"use client";
import { useEffect, useState } from "react";
import { FileText, BriefcaseBusiness, ListChecks, ArrowRight } from "lucide-react";
import { usePreferences } from "@/components/preferences";

type Goal = "cv" | "offer" | "tracker";
export function GettingStarted({ initiallyCollapsed = false, ownerId, busy, onCv, onOffer, onTracker, onImport, importDisabled }: {
  initiallyCollapsed?: boolean; ownerId: string; busy: boolean; onCv: () => void; onOffer: () => void; onTracker: () => void; onImport: () => void; importDisabled: boolean;
}) {
  const { t } = usePreferences();
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [goal, setGoal] = useState<Goal | null>(null);
  const key = "career-start-guide:" + ownerId;
  useEffect(() => {
    let dismissed = false;
    try { dismissed = localStorage.getItem(key) === "dismissed"; } catch { /* Guide remains available without browser storage. */ }
    // Hydrate this account's optional browser preference after server rendering.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisible(!dismissed && !initiallyCollapsed); setReady(true);
  }, [key, initiallyCollapsed]);
  function dismiss() {
    setVisible(false); setGoal(null);
    try { localStorage.setItem(key, "dismissed"); } catch { /* Still dismiss for this visit. */ }
  }
  function start() {
    if (!goal || busy) return;
    dismiss();
    ({ cv: onCv, offer: onOffer, tracker: onTracker })[goal]();
  }
  if (!ready) return null;
  if (!visible) return <button type="button" className="text-button start-guide-reopen" onClick={() => setVisible(true)}>{t("Help me get started")}</button>;
  const choices = [
    { id: "cv" as const, title: "Prepare my CV", text: "Start from your profile, with or without an existing CV. No job offer needed.", icon: FileText },
    { id: "offer" as const, title: "Apply to a job offer", text: "Add an offer, assess the match and prepare your CV or cover letter.", icon: BriefcaseBusiness },
    { id: "tracker" as const, title: "Track my applications", text: "Find your applications, update their status and plan your next action.", icon: ListChecks },
  ];
  const steps = goal === "cv" ? ["Add only the career details you need, now or later.", "Choose and edit the content of your CV.", "Review your document before exporting or sharing it."] : goal === "offer" ? ["Paste the job description or enter its details.", "Analyze the match when your profile is ready, or continue to documents.", "Prepare your documents and track the application."] : ["Open an existing application, or add an offer if your list is empty.", "Record its status, dates and notes.", "Set the next action and a reminder if useful."];
  return <section className="panel start-guide" aria-labelledby="start-guide-title">
    <div className="start-guide-heading"><div><h2 id="start-guide-title">{t("What would you like to do first?")}</h2><p>{t("Choose your goal. You can start without completing your entire profile.")}</p></div><button type="button" className="button button-quiet small-button" onClick={dismiss}>{t("Skip for now")}</button></div>
    <div className="start-guide-choices" role="group" aria-label={t("Choose your goal")}>
      {choices.map(({id,title,text,icon:Icon}) => <button key={id} type="button" className={"start-guide-choice" + (goal === id ? " selected" : "")} aria-pressed={goal === id} onClick={() => setGoal(id)}><Icon size={22} aria-hidden="true"/><strong>{t(title)}</strong><span>{t(text)}</span></button>)}
    </div>
    {goal && <div className="start-guide-plan" aria-live="polite"><h3>{t(choices.find(choice => choice.id === goal)!.title)}</h3><ol>{steps.map(step => <li key={step}>{t(step)}</li>)}</ol><div className="start-guide-actions"><button type="button" className="button button-primary" disabled={busy} onClick={start}>{t(goal === "cv" ? "Prepare my CV" : goal === "offer" ? "Add a job offer" : "Open my applications")}<ArrowRight size={16} aria-hidden="true"/></button>{goal === "cv" && <button type="button" className="button button-outline" disabled={busy || importDisabled} onClick={onImport}>{t("Import my existing CV (optional)")}</button>}</div></div>}
  </section>;
}
