"use client";
import {useId,useState} from "react";
import {Mic} from "lucide-react";
import {VoiceExperienceDialog} from "./voice-experience";
import {PointCost} from "./points-wallet";
import {usePreferences} from "./preferences";
import type {VoiceSettings} from "@/lib/voice/settings";

/** Voice entry appends reviewed text; it never replaces existing keyboard input. */
export function VoiceTextarea({label,value,onChange,maxLength,rows,disabled,settings,recoveryOwner}:{label:string;value:string;onChange:(value:string)=>void;maxLength:number;rows:number;disabled?:boolean;settings:VoiceSettings;recoveryOwner?:string}){
 const id=useId();const {locale}=usePreferences();const fr=locale==="fr";const [open,setOpen]=useState(false);
 const remaining=Math.max(0,maxLength-value.length-(value?2:0));
 return <div className="voice-textarea"><label className="form-field" htmlFor={id}><span className="field-label">{label}</span><textarea id={id} disabled={disabled||open} rows={rows} maxLength={maxLength} value={value} onChange={e=>onChange(e.target.value)}/></label>
 <div className="voice-textarea-actions"><button type="button" className="button button-outline small-button" disabled={disabled||!settings.enabled||remaining===0} onClick={()=>setOpen(true)}><Mic size={16} aria-hidden="true"/>{fr?"Dicter au microphone":"Dictate with microphone"}<PointCost action="transcribe"/></button><small>{!settings.enabled?(fr?"La transcription est actuellement indisponible.":"Transcription is currently unavailable."):(fr?"Le texte dicté sera ajouté après votre saisie.":"Dictated text will be added after your text.")}</small></div>
 {open&&<VoiceExperienceDialog open settings={settings} profileSkills={[]} recoveryOwner={recoveryOwner} onClose={()=>setOpen(false)} textEntry={{title:label,applyLabel:fr?"Ajouter au texte":"Add to text",maxLength:remaining,description:fr?"Enregistrez ou importez un audio, puis relisez la transcription avant de l’ajouter. Votre texte existant est conservé.":"Record or upload audio, then review the transcript before adding it. Your existing text is preserved.",onApply:text=>{onChange([value,text].filter(Boolean).join("\n\n"));setOpen(false);}}}/>}
 </div>;
}
