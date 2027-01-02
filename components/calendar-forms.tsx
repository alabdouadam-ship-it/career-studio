"use client";
import {CalendarRecurringForm} from "./calendar-recurring-form";
import {useCalendarClock} from "./use-calendar-clock";
import {shiftCalendarEnd} from "@/lib/calendar/shift-end";
import { useId, useState } from "react";
import { useCalendarPreferences as usePreferences } from "./calendar-audience";
import { fromLocalInput, toLocalInput, calendarCategories, type CalendarEntry, type CalendarInvitation, type CalendarBooking } from "@/lib/calendar/types";

export function EntryForm({ item, initialStart, busy, save, saveSeries, groups=[] }: { saveSeries?:(p:unknown)=>void; groups?:string[]; item?: CalendarEntry; initialStart?: string; busy: boolean; save: (p: unknown) => void }) {
  const { t,locale } = usePreferences();const groupId=useId();const [group,setGroup]=useState(item?.availability_group??"");
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate()+1); tomorrow.setHours(14,0,0,0);
  const [category,setCategory]=useState(item?.category ?? "availability");
  const [activityTitle,setActivityTitle]=useState(item && item.category!=="availability" ? item.title : "");
  const [mode,setMode]=useState(item?.mode ?? "range");
  const [duration,setDuration]=useState(item?.duration ?? 30);
  const [start,setStart]=useState(toLocalInput(item?.starts_at ?? initialStart ?? tomorrow.toISOString()));
  const [end,setEnd]=useState(toLocalInput(item?.ends_at ?? new Date(initialStart ? Date.parse(initialStart)+1800000 : tomorrow.getTime()+7200000).toISOString()));
  const [error,setError]=useState("");
  const [recurring,setRecurring]=useState(false);
  const [notes,setNotes]=useState(item?.notes??"");
  return <><div hidden={recurring}>{/* Keep the single-slot draft mounted while exploring a series. */}<form onSubmit={(event)=>{event.preventDefault(); const f=new FormData(event.currentTarget); try { const a=fromLocalInput(start); save({ ...(item?{id:item.id,revision:item.revision}:{}),category,availability_group:category==="availability"?group.trim():"",mode,duration,title:category==="availability"?(item?.category==="availability"?item.title:t("Interview availability")):activityTitle,notes:f.get("notes"),starts_at:a,ends_at:category==="availability"&&mode==="fixed"?new Date(Date.parse(a)+duration*60000).toISOString():fromLocalInput(end) }); } catch {setError("Check the start, end and interview duration.");} }}><fieldset disabled={busy} className="calendar-form">
    {!item&&category==="availability"&&saveSeries&&<button type="button" className="button button-outline" onClick={()=>setRecurring(true)}>{locale==="fr"?"Répéter sur plusieurs jours…":"Repeat across multiple days…"}</button>}
    <label>{t("Category")}<select value={category} onChange={e=>setCategory(e.target.value as CalendarEntry["category"])}>{Object.entries(calendarCategories).filter(([k])=>k!=="interviews").map(([k,v])=><option key={k} value={k}>{t(v)}</option>)}</select></label>
    {category!=="availability"&&<label>{t("Title")}<input name="title" required maxLength={200} value={activityTitle} onChange={e=>setActivityTitle(e.target.value)} /></label>}
    {category==="availability"&&<><label>{locale==="fr"?"Catégorie de rendez-vous (facultatif)":"Appointment category (optional)"}<input list={groupId} maxLength={80} value={group} onChange={e=>setGroup(e.target.value)} placeholder={locale==="fr"?"Ex. Entretien, premier échange, échange technique":"E.g. Interview, initial chat, technical discussion"}/><datalist id={groupId}>{groups.map(g=><option value={g} key={g}/>)}</datalist><small>{locale==="fr"?"Choisissez une catégorie existante ou saisissez-en une nouvelle. Elle permettra de sélectionner les créneaux proposés depuis votre vitrine.":"Choose an existing category or enter a new one. Use it to select slots offered through your showcase."}</small></label><fieldset className="calendar-mode-options"><legend>{t("Availability type")}</legend><label><input type="radio" name="availability-mode" value="range" checked={mode==="range"} onChange={()=>setMode("range")}/>{t("Time window")}</label><label><input type="radio" name="availability-mode" value="fixed" checked={mode==="fixed"} onChange={()=>setMode("fixed")}/>{t("Exact start time")}</label></fieldset><label>{t("Interview duration (minutes)")}<input type="number" min={15} max={240} step={5} required value={duration} onChange={e=>setDuration(Number(e.target.value))}/></label><div className="calendar-duration-presets" role="group" aria-label={locale==="fr"?"Durées rapides":"Quick durations"}>{[15,30,45,60].map(mins=><button key={mins} type="button" className="button button-outline small-button" aria-pressed={duration===mins} onClick={()=>{setDuration(mins);if(mode==="fixed")setEnd(shiftCalendarEnd(start,end,start,mins));}}>{mins} min</button>)}</div></>}
    <label>{t("Start")}<input type="datetime-local" required value={start} onChange={e=>{setEnd(shiftCalendarEnd(start,end,e.target.value,duration));setStart(e.target.value);}}/></label>
    {(category!=="availability"||mode==="range")&&<label>{t("End")}<input type="datetime-local" required min={start} value={end} onChange={e=>setEnd(e.target.value)}/></label>}
    <label>{t("Private notes")}<textarea name="notes" maxLength={4000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
    <p className="field-help">{t("Time windows offer start times every 15 minutes. An exact start time offers one appointment. Activities can last up to 24 hours.")}</p>
    {error&&<p role="alert">{t(error)}</p>}<button className="button button-primary">{t(busy?"Saving…":"Save")}</button>
  </fieldset></form></div>{!item&&saveSeries&&<div hidden={!recurring}><CalendarRecurringForm initialStart={start} setStart={value=>{setEnd(shiftCalendarEnd(start,end,value,duration));setStart(value);}} duration={duration} setDuration={setDuration} group={group} setGroup={setGroup} notes={notes} setNotes={setNotes} groups={groups} busy={busy||!recurring} save={saveSeries} back={()=>setRecurring(false)}/></div>}</>;
}

export type InvitationDraft = {
  label: string;
  company: string;
  host_name: string;
  host_email: string;
  active: boolean;
  expires: string;
  total: number;
  simultaneous: number;
  approval: boolean;
  cutoff: number;
  all: boolean;
  ids: string[];
};

export function InvitationForm({
  item,
  draft,
  ownerName,
  entries,
  busy,
  save,
  onAddAvailability,
}: {
  ownerName: string;
  item?: CalendarInvitation;
  draft?: InvitationDraft | null;
  entries: CalendarEntry[];
  busy: boolean;
  save: (p: unknown) => void;
  onAddAvailability?: (currentDraft: InvitationDraft) => void;
}) {
  const { t, organizer, locale } = usePreferences();
  const fr = locale === "fr";
  const tx = (a: string, b: string) => (fr ? a : b);
  const now = useCalendarClock();

  const [label, setLabel] = useState(draft?.label ?? item?.label ?? "");
  const [company, setCompany] = useState(draft?.company ?? item?.company ?? organizer.company);
  const [hostName, setHostName] = useState(draft?.host_name ?? (item?.host_name || ownerName));
  const [hostEmail, setHostEmail] = useState(draft?.host_email ?? (item?.host_email ?? organizer.email));
  const [active, setActive] = useState(draft?.active ?? (item?.active ?? true));
  const [expires, setExpires] = useState(draft?.expires ?? (item?.expires_at ? toLocalInput(item.expires_at) : ""));
  const [total, setTotal] = useState(draft?.total ?? (item?.total_limit ?? 1));
  const [simultaneous, setSimultaneous] = useState(draft?.simultaneous ?? (item?.active_limit ?? 1));
  const [approval, setApproval] = useState(draft?.approval ?? (item?.approval ?? false));
  const [cutoff, setCutoff] = useState(draft?.cutoff ?? (item?.cutoff_hours ?? 4));
  const [all, setAll] = useState(draft?.all ?? (item ? item.slot_ids == null : true));
  const [ids, setIds] = useState<string[]>(draft?.ids ?? (item?.slot_ids ?? []));
  const [error, setError] = useState("");

  const futureSlots = entries.filter((e) => e.category === "availability" && Date.parse(e.ends_at) > now);
  const selectableSlots = entries.filter((e) => e.category === "availability" && (Date.parse(e.ends_at) > now || ids.includes(e.id)));
  const hasFutureAvailability = futureSlots.length > 0;

  function buildDraftSnapshot(): InvitationDraft {
    return {
      label,
      company,
      host_name: hostName,
      host_email: hostEmail,
      active,
      expires,
      total,
      simultaneous,
      approval,
      cutoff,
      all,
      ids,
    };
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        try {
          if (!all && !ids.length) {
            setError(
              tx(
                "Sélectionnez au moins une disponibilité, ou autorisez toutes les disponibilités.",
                "Select at least one availability, or allow all availability.",
              ),
            );
            return;
          }
          save({
            ...(item ? { id: item.id, revision: item.revision } : {}),
            label: label.trim(),
            company: company.trim(),
            host_name: hostName.trim(),
            host_email: hostEmail.trim(),
            active,
            approval,
            expires_at: expires ? fromLocalInput(expires) : null,
            total_limit: Number(total),
            active_limit: Number(simultaneous),
            cutoff_hours: Number(cutoff),
            slot_ids: all ? null : ids,
          });
        } catch {
          setError("Check the expiration date.");
        }
      }}
    >
      <fieldset disabled={busy} className="calendar-form">
        {/* 1. Recipient & visible candidate identity */}
        <label>
          {t("Recruiter / invitation name")}
          <input name="label" required maxLength={200} value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label>
          {t("Company")}
          <input name="company" maxLength={200} value={company} onChange={(e) => setCompany(e.target.value)} />
        </label>
        <fieldset className="invitation-host-fields">
          <legend>{t("Your identity on the recruiter page")}</legend>
          <p className="field-help">{t("Only the name and optional contact email entered here are shared with the invitation holder.")}</p>
          <label>
            {t("Candidate name (visible to the recruiter)")}
            <input name="host_name" required maxLength={200} value={hostName} onChange={(e) => setHostName(e.target.value)} />
          </label>
          <label>
            {t("Contact email (optional, visible to the recruiter)")}
            <input name="host_email" type="email" maxLength={320} value={hostEmail} onChange={(e) => setHostEmail(e.target.value)} />
          </label>
        </fieldset>

        {/* 2. Availability slots */}
        {!hasFutureAvailability && (
          <div className="invitation-no-slots-box" role="status">
            <strong>{tx("Vous n’avez pas encore défini de disponibilités.", "You have not set any availability yet.")}</strong>
            <p className="field-help" style={{ margin: 0 }}>
              {tx(
                "Ajoutez un créneau maintenant (vos champs ci-dessus seront conservés), ou créez le lien à l’avance : il permettra de réserver dès qu’un créneau sera ajouté.",
                "Add a time slot now (your fields above will be preserved), or create the link in advance: recipients will be able to book as soon as you add slots.",
              )}
            </p>
            {onAddAvailability && (
              <button
                type="button"
                className="button button-outline small-button"
                onClick={() => onAddAvailability(buildDraftSnapshot())}
              >
                {tx("Ajouter un créneau", "Add a time slot")}
              </button>
            )}
          </div>
        )}

        <label className="calendar-check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          {t("All interview availability, including future additions")}
        </label>
        {!all && (
          <div className="calendar-slot-checks">
            {selectableSlots.length === 0 ? (
              <p className="field-help">
                {tx("Aucun créneau disponible à sélectionner.", "No available slots to select.")}
              </p>
            ) : (
              selectableSlots.map((e) => (
                <label className="calendar-check" key={e.id}>
                  <input
                    type="checkbox"
                    checked={ids.includes(e.id)}
                    onChange={(v) => setIds(v.target.checked ? [...ids, e.id] : ids.filter((id) => id !== e.id))}
                  />
                  {e.title} · {new Date(e.starts_at).toLocaleString()}
                </label>
              ))
            )}
          </div>
        )}

        {/* 3. Advanced options collapsed by default (values preserved in state) */}
        <details className="interview-optional-contact">
          <summary>{tx("Options avancées (quotas, préavis, validation, expiration)", "Advanced options (quotas, notice, approval, expiry)")}</summary>
          <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
            <label className="calendar-check">
              <input type="checkbox" name="active" checked={active} onChange={(e) => setActive(e.target.checked)} />
              {t("Invitation active")}
            </label>
            <label className="calendar-check">
              <input type="checkbox" name="approval" checked={approval} onChange={(e) => setApproval(e.target.checked)} />
              {t("Require my approval before confirmation")}
            </label>
            <label>
              {t("Expires on (optional)")}
              <input type="datetime-local" name="expires" value={expires} onChange={(e) => setExpires(e.target.value)} />
            </label>
            <label>
              {t("Total interviews allowed")}
              <input type="number" name="total" required min={1} max={100} value={total} onChange={(e) => setTotal(Number(e.target.value))} />
            </label>
            <label>
              {t("Maximum simultaneous active reservations")}
              <input
                type="number"
                name="simultaneous"
                required
                min={1}
                max={100}
                value={simultaneous}
                onChange={(e) => setSimultaneous(Number(e.target.value))}
              />
            </label>
            <label>
              {t("Notice for booking, moving or cancelling (hours)")}
              <input type="number" name="cutoff" required min={0} max={720} value={cutoff} onChange={(e) => setCutoff(Number(e.target.value))} />
            </label>
            <p className="field-help">{t("Cancelled or declined reservations release quota. Moving an appointment does not consume another interview. Changes keep the same link and do not cancel existing appointments.")}</p>
            <p className="field-help">{t("Past unapproved requests do not consume invitation quotas.")}</p>
          </div>
        </details>

        {/* Pre-submit review summary (always visible even when advanced options are collapsed) */}
        <div className="invitation-review-summary">
          <strong>{tx("Résumé avant création", "Summary before saving")}</strong>
          <ul>
            <li>
              {tx("Identité affichée :", "Displayed identity:")}{" "}
              <strong>{hostName.trim() || ownerName || tx("Non renseignée", "Not set")}</strong>
              {hostEmail.trim() ? ` (${hostEmail.trim()})` : ""}
            </li>
            <li>
              {tx("Créneaux inclus :", "Included slots:")}{" "}
              {all
                ? hasFutureAvailability
                  ? tx(
                      `Tous vos créneaux actuels (${futureSlots.length}) et futurs ajouts`,
                      `All current slots (${futureSlots.length}) and future additions`,
                    )
                  : tx(
                      "Aucun créneau futur pour l’instant (le lien fonctionnera dès qu’un créneau sera ajouté)",
                      "No future slots yet (the link will work once a slot is added)",
                    )
                : tx(`${ids.length} créneau(x) sélectionné(s)`, `${ids.length} selected slot(s)`)}
            </li>
            <li>
              {tx("Confirmation :", "Confirmation:")}{" "}
              {approval
                ? tx("Validation manuelle requise", "Manual approval required")
                : tx("Confirmation automatique", "Automatic confirmation")}
              {" · "}
              {tx(`préavis ${cutoff} h · max ${total} entretien(s)`, `${cutoff}h notice · max ${total} interview(s)`)}
            </li>
          </ul>
          <p className="field-help" style={{ margin: 0 }}>
            {tx(
              "Aucun e-mail n’est envoyé automatiquement : créez le lien puis transmettez-le vous-même à votre contact.",
              "No email is sent automatically: create the link, then share it yourself with your contact.",
            )}
          </p>
        </div>

        {error && <p role="alert" className="inline-error">{t(error)}</p>}
        <button className="button button-primary">
          {busy
            ? tx(item ? "Enregistrement…" : "Création…", item ? "Saving…" : "Creating…")
            : item
              ? tx("Enregistrer les modifications", "Save changes")
              : tx("Créer le lien", "Create link")}
        </button>
      </fieldset>
    </form>
  );
}

export function ManualBookingForm({ booking, slot, invitations, busy, save }: { booking?:CalendarBooking; slot?:CalendarEntry; invitations:CalendarInvitation[]; busy:boolean; save:(p:unknown)=>void }) {
  const {t}=usePreferences();const [error,setError]=useState("");const [requestId]=useState(()=>crypto.randomUUID());const [start,setStart]=useState(toLocalInput(booking?.starts_at??slot?.starts_at??""));const [end,setEnd]=useState(toLocalInput(booking?.ends_at??(slot?new Date(Date.parse(slot.starts_at)+slot.duration*60000).toISOString():"")));
  return <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const times={starts_at:fromLocalInput(String(f.get("start"))),ends_at:fromLocalInput(String(f.get("end")))};save(booking?{id:booking.id,revision:booking.revision,slot_id:null,...times}:{id:requestId,slot_id:slot?.id??null,invitation_id:f.get("invitation")||null,...times,person:f.get("person"),company:f.get("company"),email:f.get("email"),job_title:f.get("job_title"),offer_url:f.get("offer_url"),details:f.get("details")});}catch{setError("Check the start, end and interview duration.");}}}><fieldset disabled={busy} className="calendar-form">
    {!booking&&<><label>{t("Linked invitation (optional)")}<select name="invitation"><option value="">{t("None")}</option>{invitations.map(i=><option value={i.id} key={i.id}>{i.label}</option>)}</select></label><ContactFields/></>}
    <label>{t("Start")}<input type="datetime-local" name="start" required value={start} onChange={e=>{setEnd(shiftCalendarEnd(start,end,e.target.value,slot?.duration??30));setStart(e.target.value);}}/></label>
    <label>{t("End")}<input type="datetime-local" name="end" required min={start} value={end} onChange={e=>setEnd(e.target.value)}/></label>
    {booking&&<p>{t("The owner can move an appointment outside the originally offered availability. Conflicts are still prevented.")}</p>}
    {error&&<p role="alert">{t(error)}</p>}<button className="button button-primary">{t(busy?"Saving…":"Save")}</button>
  </fieldset></form>;
}
export function ContactFields({ company="", person="", values }: { company?:string; person?:string; values?:Partial<Pick<CalendarBooking,"person"|"company"|"email"|"job_title"|"offer_url"|"details">> }) {
  const {t,recruiter,locale,organizer}=usePreferences();
  const initial=(name:string)=>values?String(values[name as keyof typeof values]??""):name==="company"?(company||organizer.company):name==="person"?person:"";
  return <>{[["person","Person (required)",200],["company","Company (required)",200],["email","Email (optional, not verified)",320],["job_title","Job title (optional)",300],["offer_url","Job offer link (optional)",1000]].map(([name,label,max])=>{
    const required=name==="person"||name==="company";
    if(recruiter&&name==="company")return <div key={name}><p>{locale==="fr"?"Entreprise organisatrice":"Organizing company"} : {initial("company")||"Recrutement"}</p><input type="hidden" name="company" value={initial("company")||"Recrutement"}/></div>;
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
