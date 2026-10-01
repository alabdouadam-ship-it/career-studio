"use client";
import { calendarItems } from "@/lib/calendar/display";
import { InvitationCopyButton } from "@/components/invitation-copy-button";
import { CalendarWeek } from "@/components/calendar-week";
import { useCallback, useEffect, useRef, useState } from "react";
import { changeCalendar, updateBookingDetails, readCalendar } from "@/app/actions/calendar";
import { calendarAttention } from "@/lib/calendar/attention";
import { BookingApplicationLink } from "@/components/calendar-application-link";
import type { CalendarFeed } from "@/components/use-calendar-feed";
import type { ApplicationSummary } from "@/lib/career/applications";
import type { Tracker } from "@/lib/career/tracker";
import { useCalendarClock, useCalendarReady } from "@/components/use-calendar-clock";
import { usePreferences } from "@/components/preferences";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BookingDetailsForm, EntryForm, InvitationForm, ManualBookingForm } from "@/components/calendar-forms";
import { bookingStatuses, calendarCategories, quotaUsage, type CalendarEntry, type CalendarInvitation, type CalendarBooking } from "@/lib/calendar/types";

// Read every form control, including unnamed date and duration inputs. Disabled
// state is deliberately excluded: submitting must not mark a draft as changed.
function formSnapshot(root: HTMLElement | null) {
  return JSON.stringify(Array.from(root?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("form input, form textarea, form select") ?? []).map(field =>
    [field.tagName, field.getAttribute("name"), field.type, field.value, "checked" in field ? field.checked : null]
  ));
}
type Editor = {kind:"entry";item?:CalendarEntry;initialStart?:string}|{kind:"invitation";item?:CalendarInvitation}|{kind:"book";slot?:CalendarEntry}|{kind:"move";item:CalendarBooking}|{kind:"details";item:CalendarBooking};
export function CareerCalendar({feed,ownerName,seenAt,onSeen,applications,trackers,onOpenApplication,onOpenTracker,onTrackerSaved}:{
  /** Calendar data shared with the workspace; refreshed when the owner returns to the page. */
  feed:CalendarFeed;
  ownerName:string;
  /** Last recruiter activity seen before this visit (null: unknown yet). */
  seenAt:string|null;
  onSeen:(at:string)=>void;
  applications:ApplicationSummary[];
  trackers:Record<string,Tracker>;
  onOpenApplication:(id:string)=>void;
  onOpenTracker:(id:string)=>void;
  onTrackerSaved:(tracker:Tracker)=>void;
}) {
  const now=useCalendarClock();const ready=useCalendarReady();
  const {t,locale}=usePreferences();const data=feed.data;const loading=!feed.loaded;
  const [busy,setBusy]=useState(false);const [actionError,setError]=useState("");const [notice,setNotice]=useState("");
  const error=actionError||feed.error;
  // What was new when this visit started stays marked as new during the visit.
  const [visitSince]=useState(seenAt);
  const attention=calendarAttention(data.bookings,visitSince,now);
  const freshIds=new Set(attention.fresh.map(f=>f.id));
  const latest=calendarAttention(data.bookings,null,now).latest;
  useEffect(()=>{if(feed.loaded&&!feed.error&&latest)onSeen(latest);},[feed.loaded,feed.error,latest,onSeen]);
  const [tab,setTab]=useState("calendar");const [view,setView]=useState("list");const [month,setMonth]=useState(()=>{const d=new Date();return d;});
  const [categories,setCategories]=useState(Object.keys(calendarCategories));const [state,setState]=useState("all");const [editor,setEditor]=useState<Editor|null>(null);const [invitationId,setInvitationId]=useState<string|null>(null);
  const reload=feed.reload;
  async function mutate(action:string,p:unknown){setBusy(true);setError("");setNotice("");try{const r=await changeCalendar(action,p);if(!r.ok){setError(r.error);await reload();return;}setEditor(null);if(action==="save_invitation")setTab("invitations");setNotice("Saved");await reload();}catch{setError("The change could not be saved. Please try again.");}finally{setBusy(false);}}
  // Corrects an appointment's information; its time and status do not change.
  async function saveDetails(p:unknown){setBusy(true);setError("");setNotice("");try{const r=await updateBookingDetails(p);if(!r.ok){setError(r.error);await reload();return;}setEditor(null);setNotice("Appointment information saved.");await reload();}catch{setError("The change could not be saved. Please try again.");}finally{setBusy(false);}}
  const [editorVersion,setEditorVersion]=useState(0);
  const editorElement = useRef<HTMLDivElement>(null);
  const initialForm = useRef("");
  const attachEditor = useCallback((node: HTMLDivElement | null) => {
    editorElement.current = node;
    if (node) initialForm.current = formSnapshot(node);
  }, []);
  const editorChanged = () => formSnapshot(editorElement.current) !== initialForm.current;
  const canLeaveEditor = () => !editorChanged() || window.confirm(t("Discard unsaved changes?"));
  async function reloadEditor(){
    if(!editor||editor.kind==="book"||!editor.item)return;
    if(editorChanged()&&!window.confirm(t("Replace your unsaved form with the latest saved version?")))return;
    setBusy(true);
    try {
      const r=await readCalendar();
      if(!r.ok){setError(r.error);return;}
      const id=editor.item.id;
      const next=editor.kind==="entry"?r.data.entries.find(x=>x.id===id):editor.kind==="invitation"?r.data.invitations.find(x=>x.id===id):r.data.bookings.find(x=>x.id===id);
      if(!next){setEditor(null);setError("This calendar item no longer exists.");await reload();return;}
      setEditor({...editor,item:next} as Editor);setEditorVersion(v=>v+1);setError("");await reload();
    }catch{setError("The calendar could not be loaded. Try refreshing it.");}
    finally{setBusy(false);}
  }
  const date=(s:string)=>new Date(s).toLocaleString(locale,{dateStyle:"medium",timeStyle:"short"});
  const selectedInvitation=data.invitations.find(i=>i.id===invitationId);
  const stateLabels:Record<string,string>={free:"Free",activity:"Activity"};
  // New recruiter activity is marked in every view (month, week, list).
  const items=calendarItems(data,state==="cancelled"||state==="declined").filter(i=>categories.includes(i.category)&&(state==="all"||i.status===state))
    .map(i=>i.booking&&freshIds.has(i.booking.id)?{...i,title:t("New")+" · "+i.title}:i);
  const first=new Date(month.getFullYear(),month.getMonth(),1);first.setDate(1-((first.getDay()+6)%7));const days=Array.from({length:42},(_,i)=>{const d=new Date(first);d.setDate(first.getDate()+i);return d;});
  const weekStart=new Date(month);weekStart.setHours(0,0,0,0);weekStart.setDate(weekStart.getDate()-((weekStart.getDay()+6)%7));
  const weekDays=Array.from({length:7},(_,i)=>{const d=new Date(weekStart);d.setDate(d.getDate()+i);return d;});
  function addAt(d:Date){if(!busy&&!loading)setEditor({kind:"entry",initialStart:d.toISOString()});}
  function navigate(amount:number){const d=new Date(month);if(view==="week")d.setDate(d.getDate()+amount*7);else{d.setDate(1);d.setMonth(d.getMonth()+amount);}setMonth(d);}
  const [selectedBooking,setSelectedBooking]=useState<string|null>(null);
  const actionLabels:Record<string,string>={book:"New booking",move:"Moved by the recruiter",cancel:"Cancelled by the recruiter"};
  function bookingCard(b:CalendarBooking){const fresh=attention.fresh.find(f=>f.id===b.id);return <article className={"calendar-booking-card"+(fresh?" is-new":"")} key={b.id}><h4>{b.person} · {b.company}</h4>{fresh&&<p className="calendar-new-note">{t(actionLabels[fresh.action]??"New")} · {date(fresh.at)}</p>}<p>{date(b.starts_at)} — {date(b.ends_at)}</p><span className={"calendar-status status-"+b.status}>{t(bookingStatuses[b.status])}</span><p>{b.job_title}</p>{b.status==="pending"&&Date.parse(b.starts_at)<=now&&<p className="field-help">{t("This request is in the past. Move it to a future time or decline it.")}</p>}
    <BookingApplicationLink booking={b} applications={applications} trackers={trackers} disabled={busy} onChanged={reload} onOpen={id=>{setSelectedBooking(null);onOpenApplication(id);}} onOpenTracker={id=>{setSelectedBooking(null);onOpenTracker(id);}} onTrackerSaved={onTrackerSaved}/>{b.email&&<p>{b.email}</p>}{b.offer_url&&<p className="calendar-wrap">{b.offer_url}</p>}<p className="calendar-wrap">{b.details}</p><div className="calendar-actions">
    {b.status==="pending"&&<><button disabled={busy||Date.parse(b.starts_at)<=now} className="button button-primary small-button" onClick={()=>void mutate("approve",{id:b.id,revision:b.revision})}>{t("Approve")}</button><button disabled={busy} className="button button-outline small-button" onClick={()=>{if(window.confirm(t("Decline this appointment?")))void mutate("decline",{id:b.id,revision:b.revision});}}>{t("Decline")}</button></>}
    {["confirmed","pending","completed"].includes(b.status)&&<button disabled={busy} className="button button-outline small-button" onClick={()=>setEditor({kind:"details",item:b})}>{t("Edit the information")}</button>}
    {["confirmed","pending"].includes(b.status)&&<><button disabled={busy} className="button button-outline small-button" onClick={()=>setEditor({kind:"move",item:b})}>{t("Move appointment")}</button><button disabled={busy} className="button button-quiet small-button" onClick={()=>{if(window.confirm(t("Cancel this appointment?")))void mutate("cancel",{id:b.id,revision:b.revision});}}>{t("Cancel appointment")}</button>{b.status==="confirmed"&&Date.parse(b.ends_at)<=now&&<button disabled={busy} className="button button-outline small-button" onClick={()=>void mutate("complete",{id:b.id,revision:b.revision})}>{t("Mark completed")}</button>}</>}
  </div><details><summary>{t("Appointment history")}</summary><ul>{b.history.map((h,index)=><li key={index}>{date(h.at)} · {t(h.action)} · {t(h.by)}{h.from_start&&<> · {date(h.from_start)} → </>}{h.starts_at&&date(h.starts_at)}</li>)}</ul></details></article>;}
  if(!ready)return <p>{t("Loading…")}</p>;
  return <div className="view-stack career-calendar"><header className="calendar-heading"><div><h1>{t("Calendar")}</h1><p>{t("Times are shown in your time zone:")} {Intl.DateTimeFormat().resolvedOptions().timeZone}</p></div><div className="calendar-actions"><button className="button button-outline" disabled={busy} onClick={()=>{setError("");setBusy(true);void reload().catch(()=>setError("The calendar could not be loaded. Try refreshing it.")).finally(()=>setBusy(false));}}>{t("Refresh")}</button><button className="button button-primary" disabled={busy||loading} onClick={()=>setEditor({kind:"entry"})}>{t("Add calendar time")}</button><button className="button button-outline" disabled={busy||loading} onClick={()=>setEditor({kind:"book"})}>{t("Book manually")}</button><button className="button button-outline" disabled={busy||loading} onClick={()=>setEditor({kind:"invitation"})}>{t("Create invitation")}</button></div></header>
    <div className="calendar-actions"><button className="button button-outline" aria-pressed={tab==="calendar"} onClick={()=>setTab("calendar")}>{t("Calendar")}</button><button className="button button-outline" aria-pressed={tab==="invitations"} onClick={()=>setTab("invitations")}>{t("Invitations")} ({data.invitations.length})</button></div>
    {error&&<p className="inline-error" role="alert">{t(error)}</p>}<p role="status" aria-atomic="true">{notice?t(notice):""}</p>{loading&&<p>{t("Loading…")}</p>}
    {feed.loadedAt>0&&<p className="field-help calendar-refreshed">{t(feed.error ? "Refresh failed — last successful update at " : "Updated at ")+new Date(feed.loadedAt).toLocaleTimeString(locale,{hour:"2-digit",minute:"2-digit"})+(feed.error ? "" : " · "+t("New bookings appear when you come back to this page."))}</p>}
    {(attention.pending.length>0||attention.fresh.length>0)&&<section className="calendar-attention" aria-label={t("To look at")} role="status">
      <strong>{[attention.pending.length?attention.pending.length+" "+t(attention.pending.length===1?"request to review":"requests to review"):"",attention.fresh.length?attention.fresh.length+" "+t(attention.fresh.length===1?"new change by a recruiter":"new changes by recruiters"):""].filter(Boolean).join(" · ")}</strong>
      <ul>{data.bookings.filter(b=>attention.pending.includes(b.id)||freshIds.has(b.id)).sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)).map(b=>{const fresh=attention.fresh.find(f=>f.id===b.id);return <li key={b.id}><button className="calendar-attention-item" onClick={()=>setSelectedBooking(b.id)} type="button">
        <span className={"calendar-status status-"+b.status}>{t(b.status==="pending"?"To review":bookingStatuses[b.status])}</span>
        <span><strong>{b.person} · {b.company}</strong><small>{date(b.starts_at)}{fresh?" · "+t(actionLabels[fresh.action]??"New"):""}</small></span>
      </button></li>;})}</ul>
    </section>}
    {tab==="calendar"&&<section className="panel calendar-panel"><div className="calendar-actions">{["month","week","list"].map(v=><button key={v} className="button button-outline" aria-pressed={view===v} onClick={()=>setView(v)}>{t(v==="month"?"Month view":v==="week"?"Week view":"List view")}</button>)}{Object.entries(calendarCategories).map(([k,v])=><label key={k} className="calendar-check"><input type="checkbox" checked={categories.includes(k)} onChange={e=>setCategories(e.target.checked?[...categories,k]:categories.filter(c=>c!==k))}/>{t(v)}</label>)}<label>{t("Status")}<select value={state} onChange={e=>setState(e.target.value)}><option value="all">{t("All")}</option>{Object.entries({...stateLabels,...bookingStatuses}).map(([k,v])=><option key={k} value={k}>{t(v)}</option>)}</select></label></div>
      <div className="calendar-month-heading"><button className="button button-quiet" onClick={()=>navigate(-1)}>{t("Previous")}</button><h2>{view==="week"?weekDays[0].toLocaleDateString(locale,{day:"numeric",month:"short"})+"  -  "+weekDays[6].toLocaleDateString(locale,{day:"numeric",month:"short",year:"numeric"}):month.toLocaleDateString(locale,{month:"long",year:"numeric"})}</h2><button className="button button-quiet" onClick={()=>setMonth(new Date())}>{t("Today")}</button><button className="button button-quiet" onClick={()=>navigate(1)}>{t("Next")}</button></div>
      {view!=="list"&&<p className="field-help">{t(view==="week"?"Double-click or tap to add availability. Use arrow keys to choose a time and Enter to add.":"Double-click to add availability")}</p>}
      {view==="month"?<div className="calendar-grid">{days.slice(0,7).map(d=><strong className="calendar-weekday" key={d.toISOString()}>{d.toLocaleDateString(locale,{weekday:"short"})}</strong>)}{days.map(d=>{const next=new Date(d);next.setDate(d.getDate()+1);return <div key={d.toISOString()} className={"calendar-day "+(d.getMonth()!==month.getMonth()?"calendar-outside":"")}><button className="calendar-day-add" disabled={busy||loading} aria-label={t("Add calendar time")+"  -  "+d.toLocaleDateString(locale)} onDoubleClick={()=>{const a=new Date(d);a.setHours(9);addAt(a);}} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();const a=new Date(d);a.setHours(9);addAt(a);}}}><time>{d.getDate()}</time></button>{items.filter(i=>Date.parse(i.start)<next.getTime()&&Date.parse(i.end)>d.getTime()).map(i=><button key={i.id} className={"calendar-item category-"+i.category} onClick={()=>i.entry?setEditor({kind:"entry",item:i.entry}):setSelectedBooking(i.id)}><span>{new Date(i.start).toLocaleTimeString(locale,{hour:"2-digit",minute:"2-digit"})} {i.title}</span><small>{t(({...stateLabels,...bookingStatuses} as Record<string,string>)[i.status])}</small></button>)}</div>;})}</div>:view==="week"?<CalendarWeek days={weekDays} items={items} locale={locale} addLabel={t("Double-click or tap to add availability. Use arrow keys to choose a time and Enter to add.")} disabled={busy||loading} onAdd={addAt} onOpen={id=>{const item=items.find(i=>i.id===id);if(item?.entry)setEditor({kind:"entry",item:item.entry});else setSelectedBooking(id);}}/>:<ul className="calendar-list">{items.filter(i=>Date.parse(i.start)<new Date(month.getFullYear(),month.getMonth()+1,1).getTime()&&Date.parse(i.end)>new Date(month.getFullYear(),month.getMonth(),1).getTime()).map(i=><li key={i.id}><button className={"calendar-item category-"+i.category} onClick={()=>i.entry?setEditor({kind:"entry",item:i.entry}):setSelectedBooking(i.id)}>{date(i.start)} — {date(i.end)} · <strong>{i.title}</strong> · {t(({...stateLabels,...bookingStatuses} as Record<string,string>)[i.status])}</button></li>)}</ul>}
      {!items.length&&<p>{t("No calendar items match these filters.")}</p>}
    </section>}
    {tab==="invitations"&&<section className="panel calendar-panel"><p>{t("Invitation links stay unchanged when you edit, deactivate, reactivate or extend them.")}</p><div className="calendar-invitation-list">{data.invitations.map(inv=>{const usage=quotaUsage(data.bookings.filter(b=>b.invitation_id===inv.id),now);return <button className="button button-outline" key={inv.id} aria-pressed={invitationId===inv.id} onClick={()=>setInvitationId(inv.id)}><span className="invitation-card-content"><strong className="invitation-person">{inv.label}</strong>{inv.company&&<span className="invitation-company">{inv.company}</span>}<span className={"invitation-link-state "+(inv.active?"is-active":"")}>{t(inv.active?"Active link":"Deactivated link")}</span><span className="invitation-quota">{t("Total")}: {usage.total}/{inv.total_limit} · {t("Active reservations")}: {usage.active}/{inv.active_limit}</span></span></button>;})}</div>
      {selectedInvitation&&<div className="calendar-invitation-detail"><header className="invitation-detail-heading"><h3 className="invitation-person">{selectedInvitation.label}</h3>{selectedInvitation.company&&<p className="invitation-company">{selectedInvitation.company}</p>}</header><p>{t("Expires on (optional)")}: {selectedInvitation.expires_at?date(selectedInvitation.expires_at):t("No expiration")}</p><p>{t(selectedInvitation.approval?"Approval required":"Immediate confirmation")} · {selectedInvitation.cutoff_hours} {t("hours notice")}</p><input aria-label={t("Invitation link")} readOnly onFocus={e=>e.target.select()} value={typeof window!=="undefined"?window.location.origin+"/book/"+selectedInvitation.token:""}/><div className="calendar-actions"><InvitationCopyButton key={selectedInvitation.token} token={selectedInvitation.token}/><a className="button button-outline" href={"/book/"+selectedInvitation.token} target="_blank" rel="noreferrer">{t("Open")}</a><button className="button button-outline" disabled={busy} onClick={()=>setEditor({kind:"invitation",item:selectedInvitation})}>{t("Edit invitation")}</button><button className="button button-outline" disabled={busy} onClick={()=>void mutate("save_invitation",{...selectedInvitation,active:!selectedInvitation.active})}>{t(selectedInvitation.active?"Deactivate":"Reactivate")}</button><button className="button button-quiet" disabled={busy} onClick={()=>{if(window.confirm(t("Replace this link? The old link will stop working. Appointment history is kept.")))void mutate("rotate",{id:selectedInvitation.id,revision:selectedInvitation.revision});}}>{t("Replace link")}</button></div><p>{t("Deactivation stops new bookings and moves. Existing appointments remain visible and can be cancelled within the notice period.")}</p><h3>{t("Appointments linked to this invitation")}</h3>{data.bookings.filter(b=>b.invitation_id===selectedInvitation.id).map(bookingCard)}</div>}
      {!data.invitations.length&&<p>{t("Create an invitation to share your interview availability.")}</p>}
    </section>}
    {editor&&<Dialog open onOpenChange={open=>{if(!open&&!busy&&canLeaveEditor())setEditor(null);}}><DialogContent ref={attachEditor} key={editor.kind + ":" + editorVersion + ":" + ("item" in editor ? editor.item?.id ?? "new" : "new")} className="calendar-dialog" closeLabel={t("Close")}><DialogHeader><DialogTitle>{t(editor.kind==="entry"?"Calendar time":editor.kind==="invitation"?"Invitation":editor.kind==="book"?"Book manually":editor.kind==="details"?"Edit the information":"Move appointment")}</DialogTitle></DialogHeader>{error&&<p role="alert" className="inline-error">{t(error)}</p>}
      {editor.kind!=="book"&&editor.item&&<button type="button" className="button button-outline" disabled={busy} onClick={()=>void reloadEditor()}>{t("Reload the saved version")}</button>}
      {editor.kind==="entry"&&<><EntryForm item={editor.item} initialStart={editor.initialStart} busy={busy} save={p=>void mutate("save_entry",p)}/>{editor.item&&<div className="calendar-actions">{editor.item.category==="availability"&&<button className="button button-outline" onClick={()=>{if(canLeaveEditor())setEditor({kind:"book",slot:editor.item});}}>{t("Book this availability")}</button>}<button className="button button-quiet" disabled={busy} onClick={()=>{if(editor.item&&window.confirm(t("Delete this calendar time?")))void mutate("delete_entry",{id:editor.item.id,revision:editor.item.revision});}}>{t("Delete")}</button></div>}</>}
      {editor.kind==="invitation"&&<InvitationForm ownerName={ownerName} item={editor.item} entries={data.entries} busy={busy} save={p=>void mutate("save_invitation",p)}/>}
      {editor.kind==="book"&&<ManualBookingForm slot={editor.slot} invitations={data.invitations} busy={busy} save={p=>void mutate("book",p)}/>}
      {editor.kind==="move"&&<ManualBookingForm booking={editor.item} invitations={data.invitations} busy={busy} save={p=>void mutate("move",p)}/>}
      {editor.kind==="details"&&<BookingDetailsForm booking={editor.item} busy={busy} save={p=>void saveDetails(p)}/>}
    </DialogContent></Dialog>}
    {selectedBooking&&!editor&&<Dialog open onOpenChange={open=>{if(!open&&!busy)setSelectedBooking(null);}}><DialogContent className="calendar-dialog" closeLabel={t("Close")}><DialogHeader><DialogTitle>{t("Interview details")}</DialogTitle></DialogHeader>{error&&<p role="alert">{t(error)}</p>}{data.bookings.filter(b=>b.id===selectedBooking).map(bookingCard)}</DialogContent></Dialog>}
  </div>;
}
