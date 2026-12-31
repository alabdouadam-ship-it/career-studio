"use client";
import {useEffect,useState} from "react";
import {usePreferences} from "./preferences";
import {bookingStatuses, type CalendarBooking} from "@/lib/calendar/types";
type Interview=Pick<CalendarBooking,"id"|"starts_at"|"ends_at"|"status"|"revision">;
export function RecruiterCandidateInterviews({candidate}:{candidate:string}) {
 const {locale,t}=usePreferences();const fr=locale==="fr";
 const [offset,setOffset]=useState(0),[retry,setRetry]=useState(0);
 const [result,setResult]=useState<{key:string;bookings:Interview[];total:number;error:boolean}|null>(null);
 const key=candidate+":"+offset+":"+retry;
 useEffect(()=>{const abort=new AbortController();void fetch("/api/recruiter/calendar-links?candidate="+candidate+"&offset="+offset,{signal:abort.signal,cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(!abort.signal.aborted)setResult({key,bookings:d.bookings,total:d.total,error:false});}).catch(()=>{if(!abort.signal.aborted)setResult({key,bookings:[],total:0,error:true});});return()=>abort.abort();},[candidate,offset,key]);
 const loaded=result?.key===key;
 return <section className="recruiter-proposal"><h3>{fr?"Entretiens du calendrier":"Calendar interviews"}</h3><p>{fr?"Ces rendez-vous suivent les déplacements et annulations du calendrier. Pour associer un rendez-vous, ouvrez-le dans le calendrier puis choisissez ce dossier.":"These appointments reflect calendar moves and cancellations. To link an appointment, open it in the calendar and select this record."}</p>
 {!loaded?<p role="status">{t("Loading…")}</p>:result.error?<p role="alert">{fr?"Chargement des entretiens impossible.":"Could not load interviews."}</p>:<><ul>{result.bookings.map(b=><li key={b.id}><a href={"/recruiter?view=calendar&booking="+b.id}>{new Date(b.starts_at).toLocaleString(locale)} — {new Date(b.ends_at).toLocaleTimeString(locale,{hour:"2-digit",minute:"2-digit"})}</a> · <span className={"calendar-status status-"+b.status}>{t(bookingStatuses[b.status])}</span></li>)}</ul>{!result.total&&<p>{fr?"Aucun rendez-vous lié à ce dossier.":"No appointments linked to this record."}</p>}<div className="recruiter-actions">{offset>0&&<button type="button" className="button button-outline" onClick={()=>setOffset(Math.max(0,offset-50))}>{t("Previous")}</button>}{offset+50<result.total&&<button type="button" className="button button-outline" onClick={()=>setOffset(offset+50)}>{t("Next")}</button>}</div></>}
 <div className="recruiter-actions"><button type="button" className="button button-outline" onClick={()=>setRetry(n=>n+1)}>{t("Refresh")}</button><a className="button button-outline" href="/recruiter?view=calendar">{fr?"Ouvrir le calendrier / inviter le candidat":"Open calendar / invite candidate"}</a></div></section>;
}
