"use client";
import { useState } from "react";
import { readInvitation, bookInvitation } from "@/app/actions/calendar";
import { useCalendarClock, useCalendarReady } from "@/components/use-calendar-clock";
import { usePreferences, PreferenceControls } from "@/components/preferences";
import { ContactFields } from "@/components/calendar-forms";
import { bookingStatuses, type GuestData, type CalendarSlot } from "@/lib/calendar/types";

export function RecruiterCalendar({ token, initial }: { token:string; initial:GuestData }) {
  const now=useCalendarClock();const ready=useCalendarReady();
  const {t,locale}=usePreferences();const [data,setData]=useState(initial);const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
  const [requestId,setRequestId]=useState("");
  const [moving,setMoving]=useState<string|null>(null);const [selected,setSelected]=useState<CalendarSlot|null>(null);
  const date=(s:string)=>new Date(s).toLocaleString(locale,{dateStyle:"medium",timeStyle:"short"});
  const dayKey=(s:string)=>new Date(s).toLocaleDateString("sv-SE");
  const days=Array.from(new Set(data.slots.map(s=>dayKey(s.starts_at))));
  const inactive=!data.invitation.active||Boolean(data.invitation.expires_at&&Date.parse(data.invitation.expires_at)<=now);
  const full=data.reservation_limit_reached;
  async function refresh(id?:string){const r=await readInvitation(token,id);if(r.ok){setData(r.data);return true;}setError(r.error);return false;}
  async function change(action:string,p:unknown){setBusy(true);setError("");setNotice("");try{const r=await bookInvitation(token,action,p);if(!r.ok){setError(r.error);await refresh(moving??undefined);return;}setMoving(null);setSelected(null);setNotice("Your appointment change was saved. Check its status below.");await refresh();}catch{setError("The calendar could not be saved. Check the fields, connection and database migration.");}finally{setBusy(false);}}
  if(!ready)return <p>{t("Loading…")}</p>;
  return <main className="recruiter-calendar"><header><h1>{t("Book an interview")}</h1><PreferenceControls/><div className="recruiter-identity"><h2>{data.invitation.label}</h2>{data.invitation.company&&<p>{data.invitation.company}</p>}</div><p>{t("Times are shown in your time zone:")} <strong>{Intl.DateTimeFormat().resolvedOptions().timeZone}</strong></p></header>
    <section className="panel calendar-panel"><p>{t(data.invitation.approval?"Your request needs approval. Pending requests do not hold the time until accepted.":"Your reservation is confirmed immediately when the time is still available.")}</p><p>{data.invitation.cutoff_hours} {t("hours notice")}</p>
      <p>{t("Keep this private link to view, cancel or move your appointments. No email or notification is sent.")}</p>
      {inactive&&<p role="status">{t("This invitation is inactive or expired. Existing appointments remain visible.")}</p>}
      {full&&!moving&&<p role="status">{t("This invitation has reached its reservation limit.")}</p>}
      {error&&<p className="inline-error" role="alert">{t(error)}</p>}{notice&&<p role="status">{t(notice)}</p>}
      <button className="button button-outline" disabled={busy} onClick={()=>{setBusy(true);setError("");void refresh(moving??undefined).catch(()=>setError("The calendar could not be saved. Check the fields, connection and database migration.")).finally(()=>setBusy(false));}}>{t("Refresh")}</button>
    </section>
    {!inactive&&(!full||moving)&&<section className="panel calendar-panel"><h2>{t(moving?"Choose a new time":"Available interview times")}</h2>{moving&&<p>{t("A move replaces your existing appointment. If approval is required, the new time becomes a pending request and the old time is released.")}</p>}
      <div className="recruiter-agenda">{days.map(d=><section className="recruiter-agenda-day" key={d}><h3>{new Date(d+"T12:00:00").toLocaleDateString(locale,{dateStyle:"full"})}</h3><ul className="calendar-public-slots">{data.slots.filter(s=>dayKey(s.starts_at)===d).map(s=><li key={s.slot_id+s.starts_at}><button disabled={busy} aria-pressed={selected?.slot_id===s.slot_id&&selected.starts_at===s.starts_at} className="button button-outline" onClick={()=>{setSelected(s);setRequestId(crypto.randomUUID());}}><strong>{new Date(s.starts_at).toLocaleTimeString(locale,{hour:"2-digit",minute:"2-digit"})}  -  {new Date(s.ends_at).toLocaleTimeString(locale,{hour:"2-digit",minute:"2-digit"})}</strong><span>{s.duration} min  -  {t(s.mode==="fixed"?"Exact start time":"Time window")}</span></button></li>)}</ul></section>)}</div>
      {!days.length&&<p>{t("No available times. Contact the calendar owner for more availability.")}</p>}
      {selected&&<form className="calendar-booking-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const old=data.bookings.find(b=>b.id===moving);void change(old?"move":"book",old?{id:old.id,revision:old.revision,slot_id:selected.slot_id,starts_at:selected.starts_at,ends_at:selected.ends_at}:{id:requestId,slot_id:selected.slot_id,starts_at:selected.starts_at,ends_at:selected.ends_at,person:f.get("person"),company:f.get("company"),email:f.get("email"),job_title:f.get("job_title"),offer_url:f.get("offer_url"),details:f.get("details")});}}><fieldset disabled={busy} className="calendar-form"><h3>{date(selected.starts_at)} — {date(selected.ends_at)}</h3>{!moving&&<ContactFields company={data.invitation.company} person={data.invitation.label}/>}<button className="button button-primary">{t(moving?"Confirm move":data.invitation.approval?"Request this appointment":"Confirm reservation")}</button></fieldset></form>}
      {moving&&<button className="button button-quiet" disabled={busy} onClick={()=>{setMoving(null);setSelected(null);setBusy(true);void refresh().catch(()=>setError("The calendar could not be saved. Check the fields, connection and database migration.")).finally(()=>setBusy(false));}}>{t("Cancel move")}</button>}
    </section>}
    <section className="panel calendar-panel"><h2>{t("Appointments linked to this invitation")}</h2>{data.bookings.length===0&&<p>{t("No appointments yet.")}</p>}{data.bookings.map(b=>{const withinDeadline=Date.parse(b.starts_at)>=now+data.invitation.cutoff_hours*3600000;return <article className="calendar-booking-card" key={b.id}><h3>{b.person} · {b.company}</h3><p>{date(b.starts_at)} — {date(b.ends_at)}</p><strong className={"calendar-status status-"+b.status}>{t(bookingStatuses[b.status])}</strong><p>{b.job_title}</p><p>{b.email}</p><p className="calendar-wrap">{b.offer_url}</p><p className="calendar-wrap">{b.details}</p>
      {["pending","confirmed"].includes(b.status)&&<><div className="calendar-actions"><button className="button button-outline" disabled={busy||!withinDeadline||inactive} onClick={()=>{setBusy(true);setError("");setSelected(null);void refresh(b.id).then(ok=>{if(ok)setMoving(b.id);}).catch(()=>setError("The calendar could not be saved. Check the fields, connection and database migration.")).finally(()=>setBusy(false));}}>{t("Move appointment")}</button><button className="button button-quiet" disabled={busy||!withinDeadline} onClick={()=>{if(window.confirm(t("Cancel this appointment?")))void change("cancel",{id:b.id,revision:b.revision});}}>{t("Cancel appointment")}</button></div>{!withinDeadline&&<p>{t("The change deadline has passed. Contact the calendar owner.")}</p>}</>}
      <details><summary>{t("Appointment history")}</summary><ul>{b.history.map((h,i)=><li key={i}>{date(h.at)} · {t(h.action)}{h.from_start&&<> · {date(h.from_start)} → </>}{h.starts_at&&date(h.starts_at)}</li>)}</ul></details>
    </article>;})}</section>
  </main>;
}
