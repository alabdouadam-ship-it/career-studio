"use client";
import { CalendarDownload } from "./calendar-download";
import { useEffect, useRef, useState } from "react";
import { useConfirmAction } from "./confirm-action";
import { sameCalendarSlot, availableSelection } from "@/lib/calendar/selection";
import { readInvitation, bookInvitation } from "@/app/actions/calendar";
import { useCalendarClock, useCalendarReady } from "@/components/use-calendar-clock";
import { PreferenceControls } from "@/components/preferences";
import {useCalendarPreferences as usePreferences,CalendarAudience,CalendarGuest} from "./calendar-audience";
import { ContactFields } from "@/components/calendar-forms";
import { bookingStatuses, type GuestData, type CalendarSlot } from "@/lib/calendar/types";

export function RecruiterCalendar(props: {token:string;initial:GuestData}) {return <CalendarAudience.Provider value={props.initial.invitation.owner_kind==="recruiter"}><CalendarGuest.Provider value={true}><GuestCalendar {...props}/></CalendarGuest.Provider></CalendarAudience.Provider>;}
function GuestCalendar({ token, initial }: { token:string; initial:GuestData }) {
  const now=useCalendarClock();const ready=useCalendarReady();
  const {t,locale,recruiter}=usePreferences();const {confirm,confirmation}=useConfirmAction();const [data,setData]=useState(initial);const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [notice,setNotice]=useState("");
  const changing=useRef(false);
  const bookingFormRef=useRef<HTMLFormElement>(null);
  const [refreshError,setRefreshError]=useState("");
  const [requestId,setRequestId]=useState("");
  const [moving,setMoving]=useState<string|null>(null);const [selected,setSelected]=useState<CalendarSlot|null>(null);
  useEffect(()=>{if(selected&&bookingFormRef.current){bookingFormRef.current.scrollIntoView({block:"nearest",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});}},[selected]);
  const date=(s:string)=>new Date(s).toLocaleString(locale,{dateStyle:"medium",timeStyle:"short"});
  const dayKey=(s:string)=>new Date(s).toLocaleDateString("sv-SE");
  const days=Array.from(new Set(data.slots.filter(s=>Date.parse(s.starts_at)>=now+data.invitation.cutoff_hours*3600000).map(s=>dayKey(s.starts_at))));
  const inactive=!data.invitation.active||Boolean(data.invitation.expires_at&&Date.parse(data.invitation.expires_at)<=now);
  const full=data.reservation_limit_reached;
  async function refresh(id?:string){
    let r;
    try{r=await readInvitation(token,id);}catch{setRefreshError("The calendar could not be loaded. Try refreshing it.");return null;}
    if(r.ok){setData(r.data);setRefreshError("");setSelected(previous=>previous&&r.data.slots.some(s=>sameCalendarSlot(s,previous))?previous:null);return r.data;}
    setRefreshError(r.error);return null;
  }
  async function change(action:string,p:unknown){
    if(changing.current)return;
    changing.current=true;setBusy(true);setError("");setNotice("");
    try{
      if(action==="book"||action==="move"){
        const fresh=await refresh(moving??undefined);
        if(!fresh)return;
        const usable=availableSelection(selected,fresh.slots,fresh.invitation.cutoff_hours,Date.now());
        if((action==="move"&&!fresh.bookings.some(b=>b.id===moving&&["pending","confirmed"].includes(b.status)))||!usable||!fresh.invitation.active||(fresh.invitation.expires_at&&Date.parse(fresh.invitation.expires_at)<=Date.now())||(action==="book"&&fresh.reservation_limit_reached)){
          setSelected(null);setError("This time is no longer available. Choose another time.");return;
        }
      }
      const r=await bookInvitation(token,action,p);
      if(!r.ok){setError(r.error);if(action!=="cancel")setSelected(null);await refresh(moving??undefined);return;}
      setMoving(null);setSelected(null);setNotice(action==="book"?(data.invitation.approval?(locale==="fr"?"Demande envoyée, en attente de confirmation.":"Request sent, awaiting confirmation."):(locale==="fr"?"Entretien confirmé.":"Interview confirmed.")):"Your appointment change was saved. Check its status below.");await refresh();
    }catch{setError("The change could not be saved. Please try again.");}
    finally{changing.current=false;setBusy(false);}
  }
  if(!ready)return <p>{t("Loading…")}</p>;
  const hasBookableSlots = !inactive && !full && days.length > 0;
  return <main className="recruiter-calendar"><header><h1>{data.invitation.host_name ? <>{t("Interview with ")}<strong>{data.invitation.host_name}</strong></> : t("Book an interview")}</h1>{data.invitation.host_email ? <p>{t("Contact the candidate: ")}<a href={"mailto:"+data.invitation.host_email}>{data.invitation.host_email}</a></p> : <p className="field-help">{t("To contact the candidate, reply to the message that contained this invitation link.")}</p>}<div className="recruiter-identity"><p className="field-help">{t("Invitation for")}</p><h2>{data.invitation.label}</h2>{data.invitation.company&&<p>{data.invitation.company}</p>}</div></header>
    {(inactive || (full && !moving) || (!inactive && !full && !days.length)) && (
      <section className="panel calendar-panel" role="status">
        {inactive && <p><strong>{t("This invitation is inactive or expired. Existing appointments remain visible.")}</strong></p>}
        {full && !moving && <p><strong>{t("This invitation has reached its reservation limit.")}</strong></p>}
        {!inactive && !full && !days.length && <p><strong>{t("No available times. Contact the calendar owner for more availability.")}</strong></p>}
      </section>
    )}
    <section className="panel calendar-panel">
      {hasBookableSlots && (
        <div className="calendar-info-pills">
          <span className="calendar-info-pill">{t(data.invitation.approval?"Approval required":"Immediate confirmation")}</span>
          <span className="calendar-info-pill">{data.invitation.cutoff_hours} {t("hours notice")}</span>
          <span className="calendar-info-pill">{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
        </div>
      )}
      <PreferenceControls/>
      <p className="field-help">{locale === "fr" ? "Conservez ce lien privé pour consulter, déplacer ou annuler votre rendez-vous. Si vous indiquez votre e-mail, un récapitulatif pourra vous être transmis." : "Keep this private link to view, move or cancel your appointment. If you enter your email, a summary may be sent to you."}</p>
      {error&&<p className="inline-error" role="alert">{t(error)}</p>}{refreshError&&<p className="inline-error" role="alert">{t(refreshError)}</p>}<p role="status" aria-atomic="true">{notice?t(notice):""}</p>
      <button className="button button-outline" disabled={busy} onClick={()=>{setBusy(true);setError("");void refresh(moving??undefined).catch(()=>setError("The calendar could not be loaded. Try refreshing it.")).finally(()=>setBusy(false));}}>{t("Refresh")}</button>
    </section>
    {!inactive&&(!full||moving)&&<section className="panel calendar-panel"><h2>{t(moving?"Choose a new time":"Available interview times")}</h2>{moving&&<p>{t("A move replaces your existing appointment. If approval is required, the new time becomes a pending request and the old time is released.")}</p>}
      <div className="recruiter-agenda">{days.map(d=><section className="recruiter-agenda-day" key={d}><h3>{new Date(d+"T12:00:00").toLocaleDateString(locale,{dateStyle:"full"})}</h3><ul className="calendar-public-slots">{data.slots.filter(s=>dayKey(s.starts_at)===d&&Date.parse(s.starts_at)>=now+data.invitation.cutoff_hours*3600000).map(s=><li key={s.slot_id+s.starts_at}><button disabled={busy} aria-pressed={selected?.slot_id===s.slot_id&&selected.starts_at===s.starts_at} className="button button-outline" onClick={()=>{setSelected(s);setRequestId(crypto.randomUUID());}}><strong>{new Date(s.starts_at).toLocaleTimeString(locale,{hour:"2-digit",minute:"2-digit"})}  -  {new Date(s.ends_at).toLocaleTimeString(locale,{hour:"2-digit",minute:"2-digit"})}</strong><span>{s.duration} min  -  {t(s.mode==="fixed"?"Exact start time":"Time window")}</span></button></li>)}</ul></section>)}</div>
      {!days.length&&<p>{t("No available times. Contact the calendar owner for more availability.")}</p>}
      {selected&&<form ref={bookingFormRef} className="calendar-booking-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const old=data.bookings.find(b=>b.id===moving);if(moving&&!old){setSelected(null);setMoving(null);return;}void change(old?"move":"book",old?{id:old.id,revision:old.revision,slot_id:selected.slot_id,starts_at:selected.starts_at,ends_at:selected.ends_at}:{id:requestId,slot_id:selected.slot_id,starts_at:selected.starts_at,ends_at:selected.ends_at,person:f.get("person"),company:f.get("company"),email:f.get("email"),job_title:f.get("job_title"),offer_url:f.get("offer_url"),details:f.get("details")});}}><fieldset disabled={busy} className="calendar-form"><h3>{date(selected.starts_at)} — {date(selected.ends_at)}</h3>{!moving&&<><ContactFields company={data.invitation.company} person={data.invitation.label}/><p className="field-help">{recruiter ? (locale==="fr"?"Votre nom est nécessaire ; l’entreprise organisatrice est déjà renseignée. Vos coordonnées sont transmises au recruteur. ":"Your name is required; the organizing company is already provided. Your contact details are shared with the recruiter. ") : locale === "fr" ? "Votre nom et votre entreprise sont nécessaires à la réservation. Vos informations sont transmises au propriétaire du calendrier pour organiser cet entretien. Les autres coordonnées sont facultatives. " : "Your name and company are required to book. Your information is shared with the calendar owner to arrange this interview. Other contact details are optional. "}<a href="/privacy" target="_blank" rel="noreferrer">{locale === "fr" ? "Confidentialité et droits" : "Privacy and rights"}</a></p></>}<button className="button button-primary">{t(moving?"Confirm move":data.invitation.approval?"Request this appointment":"Confirm reservation")}</button></fieldset></form>}
      {moving&&<button className="button button-quiet" disabled={busy} onClick={()=>{setMoving(null);setSelected(null);setBusy(true);void refresh().catch(()=>setError("The calendar could not be loaded. Try refreshing it.")).finally(()=>setBusy(false));}}>{t("Cancel move")}</button>}
    </section>}
    <section className="panel calendar-panel"><h2>{t("Appointments linked to this invitation")}</h2>{data.bookings.length===0&&<p>{t("No appointments yet.")}</p>}{data.bookings.map(b=>{const withinDeadline=Date.parse(b.starts_at)>=now+data.invitation.cutoff_hours*3600000;return <article className="calendar-booking-card" key={b.id}><h3>{b.person} · {b.company}</h3><p>{date(b.starts_at)} — {date(b.ends_at)}</p><strong className={"calendar-status status-"+b.status}>{t(bookingStatuses[b.status])}</strong><p>{b.job_title}</p><p>{b.email}</p><p className="calendar-wrap">{b.offer_url}</p><p className="calendar-wrap">{b.details}</p>
      {["pending","confirmed"].includes(b.status)&&<><div className="calendar-actions"><button className="button button-outline" disabled={busy||!withinDeadline||inactive} onClick={()=>{setBusy(true);setError("");setSelected(null);void refresh(b.id).then(ok=>{if(ok)setMoving(b.id);}).catch(()=>setError("The calendar could not be loaded. Try refreshing it.")).finally(()=>setBusy(false));}}>{t("Move appointment")}</button><button className="button button-quiet" disabled={busy||!withinDeadline} onClick={async()=>{if(await confirm({title:t("Cancel this appointment?"),subject:`${b.person} · ${b.company}`,description:date(b.starts_at),action:t("Cancel appointment"),destructive:true}))void change("cancel",{id:b.id,revision:b.revision});}}>{t("Cancel appointment")}</button></div>{!withinDeadline&&<p>{t(data.invitation.host_email ? "The change deadline has passed. Contact the candidate using the email above." : "The change deadline has passed. Reply to the message that contained this invitation link to contact the candidate.")}</p>}</>}
      {b.status==="confirmed"&&<CalendarDownload id={"booking-"+b.id} title={(locale==="fr"?"Entretien : ":"Interview: ")+b.person+" · "+b.company} start={b.starts_at} end={b.ends_at} revision={b.revision}/>}<details><summary>{t("Appointment history")}</summary><ul>{b.history.map((h,i)=><li key={i}>{date(h.at)} · {t(h.action)}{h.from_start&&<> · {date(h.from_start)} → </>}{h.starts_at&&date(h.starts_at)}</li>)}</ul></details>
    </article>;})}</section>
    {confirmation}
  </main>;
}
