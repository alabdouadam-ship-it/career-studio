"use client";
import {Component,useEffect,useState,type ReactNode} from "react";
import {ShowcaseIpDiagnostics} from "./showcase-ip-diagnostics";
import {BarChart3,LockKeyhole,RefreshCw} from "lucide-react";
import {usePreferences} from "./preferences";
import {audienceResponseSchema,type AudienceResponse} from "@/lib/showcase-analytics";
type Report=AudienceResponse;
export function ShowcaseAudience(){
 const {locale}=usePreferences();const fr=locale==="fr";const [open,setOpen]=useState(false);
 return <details className="panel showcase-audience" onToggle={e=>setOpen(e.currentTarget.open)}><summary><BarChart3 size={20}/><strong>{fr?"Statistiques de ma vitrine":"My showcase statistics"}</strong><span><LockKeyhole size={14}/>{fr?"Privé · vous uniquement":"Private · only you"}</span></summary>{open&&<AudienceBoundary fr={fr}><AudienceReport/></AudienceBoundary>}</details>;
}
function AudienceReport(){
 const {locale}=usePreferences();const fr=locale==="fr";const [days,setDays]=useState("30"),[tick,setTick]=useState(0),[data,setData]=useState<Report|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(false);
 useEffect(()=>{const c=new AbortController();void fetch("/api/showcase-audience?days="+days,{signal:c.signal,cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const result=audienceResponseSchema.parse(await r.json());if(!c.signal.aborted)setData(result);}).catch(()=>{if(!c.signal.aborted)setError(true);}).finally(()=>{if(!c.signal.aborted)setBusy(false);});return()=>c.abort();},[days,tick]);
 const t=(a:string,b:string)=>fr?a:b;
 return <div><div className="audience-toolbar"><label>{t("Période","Period")}<select value={days} onChange={e=>{setBusy(true);setError(false);setData(null);setDays(e.target.value);}}>{[7,30,90].map(n=><option key={n} value={n}>{n} {t("derniers jours","last days")}</option>)}</select></label><button type="button" className="button button-outline" disabled={busy} onClick={()=>{setBusy(true);setError(false);setData(null);setTick(n=>n+1);}}><RefreshCw size={16}/>{t("Actualiser","Refresh")}</button></div>
 {busy&&<p role="status">{t("Chargement des statistiques…","Loading statistics…")}</p>}{error&&<p role="alert">{t("Statistiques temporairement indisponibles. Cliquez sur Actualiser pour réessayer. Votre vitrine et ses liens restent utilisables.","Statistics temporarily unavailable. Click Refresh to retry. Your showcase and links remain available.")}</p>}
 {data&&<>{!data.enabled&&<p className="field-help">{t("La collecte n’est pas encore activée sur ce serveur.","Collection is not enabled on this server yet.")}</p>}<div className="audience-metrics">{([['view',t('Consultations','Views')],['pdf',t('Clics PDF','PDF clicks')],['message',t('Clics message','Message clicks')],['booking',t('Clics réservation','Booking clicks')]] as const).map(([event,label])=><div key={event}><span>{label}</span><strong>{data.totals[event].toLocaleString(locale)}</strong></div>)}</div>
 <p className="field-help">{t("Des consultations, pas un nombre de personnes uniques. Vos visites lorsque vous êtes connecté et les robots identifiables sont exclus autant que possible. Un clic n’est pas une confirmation de téléchargement, d’envoi ou de rendez-vous.","Views, not unique people. Your signed-in visits and identifiable bots are excluded where possible. A click does not confirm a download, message or appointment.")}</p>
 {!data.totals.view?<p>{t("Aucune consultation comptabilisée sur cette période. Les statistiques commencent après activation et ne sont pas rétroactives.","No recorded views in this period. Statistics start after activation and are not retroactive.")}</p>:<div className="audience-columns"><section><h3>{t("Consultations par jour","Daily views")}</h3><p className="field-help">{t("Dates : heure de Paris. Les jours sans visite sont omis.","Dates use Paris time. Days without views are omitted.")}</p><ul className="audience-days">{data.days.map(d=><li key={d.day}><time dateTime={d.day}>{new Date(d.day+"T12:00:00").toLocaleDateString(locale,{day:"numeric",month:"short"})}</time><meter min={0} max={Math.max(1,...data.days.map(v=>v.views))} value={d.views} aria-label={d.day}/><strong>{d.views}</strong></li>)}</ul></section><section><h3>{t("Provenance approximative","Approximate location")}</h3><p className="field-help">{t("Les lieux avec moins de 5 consultations sont regroupés. La localisation peut être inexacte, notamment avec un VPN.","Locations with fewer than 5 views are grouped. Location may be inaccurate, especially with a VPN.")}</p>{!data.geoConfigured&&<p>{t("La base de localisation n’est pas configurée : les visites restent comptées sans ville.","The location database is not configured: views are still counted without a city.")}</p>}<ul>{data.locations.map(place=><li key={place.label}>{place.label==="unknown"?t("Zone inconnue ou regroupée","Unknown or grouped area"):place.label} <strong>{place.views}</strong></li>)}</ul></section></div>}
 <ShowcaseIpDiagnostics/>
 <p className="field-help">{t("Conservation des compteurs agrégés : 90 jours. Aucun nom, e-mail, adresse IP ou heure exacte dans les compteurs agrégés. Le diagnostic IP temporaire ci-dessus est séparé.","Aggregate retention: 90 days. No name, email, IP address or exact visit time in aggregate counts. The temporary IP diagnostics above are separate.")}</p></>}
 </div>;
}

// This optional panel must never replace the workspace if its rendering fails.
class AudienceBoundary extends Component<{children:ReactNode;fr:boolean},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){if(this.state.failed)return <div role="alert"><p>{this.props.fr?"L’affichage des statistiques a rencontré une erreur. Votre vitrine reste disponible.":"Statistics could not be displayed. Your showcase remains available."}</p><button type="button" className="button button-outline" onClick={()=>this.setState({failed:false})}>{this.props.fr?"Réessayer les statistiques":"Retry statistics"}</button></div>;return this.props.children;}
}
