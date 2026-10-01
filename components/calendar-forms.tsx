"use client";
import { useState } from "react";
import { usePreferences } from "@/components/preferences";
import { fromLocalInput, toLocalInput, calendarCategories, type CalendarEntry, type CalendarInvitation, type CalendarBooking } from "@/lib/calendar/types";

export function EntryForm({ item, initialStart, busy, save }: { item?: CalendarEntry; initialStart?: string; busy: boolean; save: (p: unknown) => void }) {
  const { t } = usePreferences();
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate()+1); tomorrow.setHours(14,0,0,0);
  const [category,setCategory]=useState(item?.category ?? "availability");
  const [activityTitle,setActivityTitle]=useState(item && item.category!=="availability" ? item.title : "");
  const [mode,setMode]=useState(item?.mode ?? "range");
  const [duration,setDuration]=useState(item?.duration ?? 30);
  const [start,setStart]=useState(toLocalInput(item?.starts_at ?? initialStart ?? tomorrow.toISOString()));
  const [end,setEnd]=useState(toLocalInput(item?.ends_at ?? new Date(initialStart ? Date.parse(initialStart)+1800000 : tomorrow.getTime()+7200000).toISOString()));
  const [error,setError]=useState("");
  return <form onSubmit={(event)=>{event.preventDefault(); const f=new FormData(event.currentTarget); try { const a=fromLocalInput(start); save({ ...(item?{id:item.id,revision:item.revision}:{}),category,mode,duration,title:category==="availability"?(item?.category==="availability"?item.title:t("Interview availability")):activityTitle,notes:f.get("notes"),starts_at:a,ends_at:category==="availability"&&mode==="fixed"?new Date(Date.parse(a)+duration*60000).toISOString():fromLocalInput(end) }); } catch {setError("Check the start, end and interview duration.");} }}><fieldset disabled={busy} className="calendar-form">
    <label>{t("Category")}<select value={category} onChange={e=>setCategory(e.target.value as CalendarEntry["category"])}>{Object.entries(calendarCategories).filter(([k])=>k!=="interviews").map(([k,v])=><option key={k} value={k}>{t(v)}</option>)}</select></label>
    {category!=="availability"&&<label>{t("Title")}<input name="title" required maxLength={200} value={activityTitle} onChange={e=>setActivityTitle(e.target.value)} /></label>}
    {category==="availability"&&<><fieldset className="calendar-mode-options"><legend>{t("Availability type")}</legend><label><input type="radio" name="availability-mode" value="range" checked={mode==="range"} onChange={()=>setMode("range")}/>{t("Time window")}</label><label><input type="radio" name="availability-mode" value="fixed" checked={mode==="fixed"} onChange={()=>setMode("fixed")}/>{t("Exact start time")}</label></fieldset><label>{t("Interview duration (minutes)")}<input type="number" min={15} max={240} step={5} required value={duration} onChange={e=>setDuration(Number(e.target.value))}/></label></>}
    <label>{t("Start")}<input type="datetime-local" required value={start} onChange={e=>setStart(e.target.value)}/></label>
    {(category!=="availability"||mode==="range")&&<label>{t("End")}<input type="datetime-local" required value={end} onChange={e=>setEnd(e.target.value)}/></label>}
    <label>{t("Private notes")}<textarea name="notes" maxLength={4000} defaultValue={item?.notes??""}/></label>
    <p className="field-help">{t("Time windows offer start times every 15 minutes. An exact start time offers one appointment. Activities can last up to 24 hours.")}</p>
    {error&&<p role="alert">{t(error)}</p>}<button className="button button-primary">{t(busy?"Saving…":"Save")}</button>
  </fieldset></form>;
}

export function InvitationForm({ item, ownerName, entries, busy, save }: { ownerName: string; item?: CalendarInvitation; entries: CalendarEntry[]; busy: boolean; save:(p:unknown)=>void }) {
  const {t}=usePreferences(); const [all,setAll]=useState(item?.slot_ids==null); const [ids,setIds]=useState(item?.slot_ids??[]); const [error,setError]=useState("");
  return <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{save({...(item?{id:item.id,revision:item.revision}:{}),label:f.get("label"),company:f.get("company"),host_name:f.get("host_name"),host_email:f.get("host_email"),active:f.has("active"),approval:f.has("approval"),expires_at:f.get("expires")?fromLocalInput(String(f.get("expires"))):null,total_limit:Number(f.get("total")),active_limit:Number(f.get("simultaneous")),cutoff_hours:Number(f.get("cutoff")),slot_ids:all?null:ids});}catch{setError("Check the expiration date.");}}}><fieldset disabled={busy} className="calendar-form">
    <label>{t("Recruiter / invitation name")}<input name="label" required maxLength={200} defaultValue={item?.label??""}/></label>
    <label>{t("Company")}<input name="company" maxLength={200} defaultValue={item?.company??""}/></label>
    <fieldset className="invitation-host-fields"><legend>{t("Your identity on the recruiter page")}</legend><p className="field-help">{t("Only the name and optional contact email entered here are shared with the invitation holder.")}</p><label>{t("Candidate name (visible to the recruiter)")}<input name="host_name" required maxLength={200} defaultValue={item?.host_name || ownerName}/></label><label>{t("Contact email (optional, visible to the recruiter)")}<input name="host_email" type="email" maxLength={320} defaultValue={item?.host_email ?? ""}/></label></fieldset>
    <label className="calendar-check"><input type="checkbox" name="active" defaultChecked={item?.active??true}/>{t("Invitation active")}</label>
    <label>{t("Expires on (optional)")}<input type="datetime-local" name="expires" defaultValue={item?.expires_at?toLocalInput(item.expires_at):""}/></label>
    <label>{t("Total interviews allowed")}<input type="number" name="total" required min={1} max={100} defaultValue={item?.total_limit??1}/></label>
    <label>{t("Maximum simultaneous active reservations")}<input type="number" name="simultaneous" required min={1} max={100} defaultValue={item?.active_limit??1}/></label>
    <label className="calendar-check"><input type="checkbox" name="approval" defaultChecked={item?.approval??false}/>{t("Require my approval before confirmation")}</label>
    <label>{t("Notice for booking, moving or cancelling (hours)")}<input type="number" name="cutoff" required min={0} max={720} defaultValue={item?.cutoff_hours??4}/></label>
    <label className="calendar-check"><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/>{t("All interview availability, including future additions")}</label>
    {!all&&<div className="calendar-slot-checks">{entries.filter(e=>e.category==="availability").map(e=><label className="calendar-check" key={e.id}><input type="checkbox" checked={ids.includes(e.id)} onChange={v=>setIds(v.target.checked?[...ids,e.id]:ids.filter(id=>id!==e.id))}/>{e.title} · {new Date(e.starts_at).toLocaleString()}</label>)}</div>}
    <p className="field-help">{t("Cancelled or declined reservations release quota. Moving an appointment does not consume another interview. Changes keep the same link and do not cancel existing appointments.")}</p>
    <p className="field-help">{t("Past unapproved requests do not consume invitation quotas.")}</p>
    <p className="field-help">{t("Anyone with this link can see and manage its appointments. Email addresses are not verified. Share one invitation per recruiter.")}</p>
    {error&&<p role="alert">{t(error)}</p>}<button className="button button-primary">{t(busy?"Saving…":"Save")}</button>
  </fieldset></form>;
}

export function ManualBookingForm({ booking, slot, invitations, busy, save }: { booking?:CalendarBooking; slot?:CalendarEntry; invitations:CalendarInvitation[]; busy:boolean; save:(p:unknown)=>void }) {
  const {t}=usePreferences();const [error,setError]=useState("");const [requestId]=useState(()=>crypto.randomUUID());
  return <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const times={starts_at:fromLocalInput(String(f.get("start"))),ends_at:fromLocalInput(String(f.get("end")))};save(booking?{id:booking.id,revision:booking.revision,slot_id:null,...times}:{id:requestId,slot_id:slot?.id??null,invitation_id:f.get("invitation")||null,...times,person:f.get("person"),company:f.get("company"),email:f.get("email"),job_title:f.get("job_title"),offer_url:f.get("offer_url"),details:f.get("details")});}catch{setError("Check the start, end and interview duration.");}}}><fieldset disabled={busy} className="calendar-form">
    {!booking&&<><label>{t("Linked invitation (optional)")}<select name="invitation"><option value="">{t("None")}</option>{invitations.map(i=><option value={i.id} key={i.id}>{i.label}</option>)}</select></label><ContactFields/></>}
    <label>{t("Start")}<input type="datetime-local" name="start" required defaultValue={toLocalInput(booking?.starts_at??slot?.starts_at??"")}/></label>
    <label>{t("End")}<input type="datetime-local" name="end" required defaultValue={toLocalInput(booking?.ends_at??(slot?new Date(Date.parse(slot.starts_at)+slot.duration*60000).toISOString():""))}/></label>
    {booking&&<p>{t("The owner can move an appointment outside the originally offered availability. Conflicts are still prevented.")}</p>}
    {error&&<p role="alert">{t(error)}</p>}<button className="button button-primary">{t(busy?"Saving…":"Save")}</button>
  </fieldset></form>;
}
export function ContactFields({ company="", person="", values }: { company?:string; person?:string; values?:Partial<Pick<CalendarBooking,"person"|"company"|"email"|"job_title"|"offer_url"|"details">> }) {
  const {t}=usePreferences();
  const initial=(name:string)=>values?String(values[name as keyof typeof values]??""):name==="company"?company:name==="person"?person:"";
  return <>{[["person","Person (required)",200],["company","Company (required)",200],["email","Email (optional, not verified)",320],["job_title","Job title (optional)",300],["offer_url","Job offer link (optional)",1000]].map(([name,label,max])=>{
    const required=name==="person"||name==="company";
    return <label key={name}><span>{required?<strong>{t(String(label))}</strong>:t(String(label))}</span><input name={String(name)} type={name==="email"?"email":"text"} required={required} maxLength={Number(max)} defaultValue={initial(String(name))}/></label>;
  })}<label>{t("Appointment details (optional, shared with the recruiter)")}<textarea name="details" maxLength={4000} defaultValue={values?.details??""}/></label></>;
}

/** Corrects the information of an appointment; its time and status stay the same. */
export function BookingDetailsForm({ booking, busy, save }: { booking: CalendarBooking; busy: boolean; save: (p: unknown) => void }) {
  const {t,locale}=usePreferences();
  const when=new Date(booking.starts_at).toLocaleString(locale,{dateStyle:"medium",timeStyle:"short"});
  return <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);save({id:booking.id,revision:booking.revision,person:String(f.get("person")??""),company:String(f.get("company")??""),email:String(f.get("email")??"").trim(),job_title:String(f.get("job_title")??""),offer_url:String(f.get("offer_url")??""),details:String(f.get("details")??"")});}}><fieldset disabled={busy} className="calendar-form">
    <p className="field-help">{t("The appointment keeps its time and status: ")+when+". "+t("The recruiter sees the corrected information and a line in the appointment history.")}</p>
    <ContactFields values={booking}/>
    <button className="button button-primary">{t(busy?"Saving…":"Save the information")}</button>
  </fieldset></form>;
}
