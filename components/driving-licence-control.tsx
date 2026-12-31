"use client";
import {Check,Car} from "lucide-react";
import {usePreferences} from "./preferences";
import {LICENCE_CATEGORIES,licenceSelections,toggleLicenceCategory} from "@/lib/career/driving-licence";

export function DrivingLicenceControl({value,onChange,showcase=false}:{value:string;onChange:(value:string)=>void;showcase?:boolean}) {
 const {locale}=usePreferences();const fr=locale==="fr";const enabled=!!value.trim();
 const selected=licenceSelections(value);
 const label=showcase?(fr?"Afficher mon permis de conduire":"Show my driving licence"):(fr?"J’ai le permis de conduire":"I have a driving licence");
 return <fieldset className="driving-licence-control"><legend>{fr?"Permis de conduire":"Driving licence"}</legend>
 <button type="button" role="switch" aria-checked={enabled} aria-label={label} className="driving-licence-switch" onClick={()=>onChange(enabled?"":"Oui")}><Car size={19} aria-hidden="true"/><strong>{label}</strong><span className="driving-licence-track" aria-hidden="true"><span/></span><span>{enabled?(fr?"Oui":"Yes"):(fr?"Non":"No")}</span></button>
 {enabled&&<><p>{fr?"Sélectionnez les catégories que vous possédez. Plusieurs choix sont possibles.":"Select the categories you hold. You can select several."}</p><div className="driving-licence-options">{LICENCE_CATEGORIES.map(category=>{const checked=selected.includes(category);const next=toggleLicenceCategory(value,category);return <button type="button" key={category} aria-pressed={checked} disabled={next.length>80} onClick={()=>onChange(next)}>{checked&&<Check size={15} aria-hidden="true"/>}{category==="B (boîte automatique)"?(fr?"B · boîte automatique":"B · automatic transmission"):category==="A"?(fr?"A · moto":"A · motorcycle"):category==="C"?(fr?"C · poids lourds":"C · heavy goods vehicles"):category==="D"?"D · bus":category}</button>;})}</div>
 {selected.filter(v=>!(LICENCE_CATEGORIES as readonly string[]).includes(v)).map(old=><div className="driving-licence-legacy" key={old}><span>{fr?"Ancienne valeur : ":"Previous value: "}{old}</span><button type="button" className="button button-quiet" onClick={()=>onChange(toggleLicenceCategory(value,old))}>{fr?"Retirer":"Remove"}</button></div>)}</>}
 <small>{showcase?(fr?"Désactivez pour masquer le permis sur cette vitrine. Votre profil personnel reste inchangé.":"Switch off to hide your licence on this showcase. Your personal profile is unchanged."):(fr?"Cette information apparaît dans l’en-tête de votre CV. Aucun numéro de permis n’est demandé.":"This information appears in your CV header. No licence number is requested.")}</small>
 </fieldset>;
}
