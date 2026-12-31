"use client";
import {createContext,useContext} from "react";
import {usePreferences} from "./preferences";
export const CalendarAudience=createContext(false);
export const CalendarGuest=createContext(false);
export const CalendarOrganizer=createContext({company:"",email:""});
export function useCalendarPreferences(){
 const guest=useContext(CalendarGuest);const preferences=usePreferences();const recruiter=useContext(CalendarAudience);const organizer=useContext(CalendarOrganizer);
 const replacements:Record<string,[string,string]>={
  "Appointment details (optional, shared with the recruiter)":["Détails du rendez-vous (facultatif, partagé avec le candidat)","Appointment details (optional, shared with the candidate)"],
  "Moved by the recruiter":["Déplacé par le candidat","Moved by the candidate"],
  "Cancelled by the recruiter":["Annulé par le candidat","Cancelled by the candidate"],
  "The recruiter sees the corrected information and a line in the appointment history.":["Le candidat voit les informations corrigées et une ligne dans l’historique du rendez-vous.","The candidate sees the corrected information and an entry in the appointment history."],
  "The change deadline has passed. Contact the candidate using the email above.":["Le délai de modification est dépassé. Contactez le recruteur à l’adresse ci-dessus.","The change deadline has passed. Contact the recruiter using the email above."],
  "The change deadline has passed. Reply to the message that contained this invitation link to contact the candidate.":["Le délai de modification est dépassé. Répondez au message contenant cette invitation pour contacter le recruteur.","The change deadline has passed. Reply to the invitation message to contact the recruiter."],
  "new change by a recruiter":["nouvelle modification par un candidat","new change by a candidate"],
  "new changes by recruiters":["nouvelles modifications par les candidats","new changes by candidates"],
  "Recruiter / invitation name":["Candidat / nom de l’invitation","Candidate / invitation name"],
  "Your identity on the recruiter page":["Votre identité sur la page d’invitation","Your identity on the invitation page"],
  "Candidate name (visible to the recruiter)":["Votre nom (visible au candidat)","Your name (visible to the candidate)"],
  "Contact email (optional, visible to the recruiter)":["E-mail de contact (facultatif, visible au candidat)","Contact email (optional, visible to the candidate)"],
  "Contact the candidate: ":["Contacter le recruteur : ","Contact the recruiter: "],
  "To contact the candidate, reply to the message that contained this invitation link.":["Pour contacter le recruteur, répondez au message contenant cette invitation.","To contact the recruiter, reply to the message containing this invitation."],
  "Anyone with this link can see and manage its appointments. Email addresses are not verified. Share one invitation per recruiter.":["Partagez une invitation par candidat. Le lien permet de gérer ses rendez-vous ; les adresses e-mail ne sont pas vérifiées.","Share one invitation per candidate. Its holder can manage its appointments; email addresses are not verified."],
 };
 return {...preferences,recruiter,organizer,t:(key:string)=>guest&&key==="Appointment details (optional, shared with the recruiter)"?preferences.t(key):recruiter&&replacements[key]?replacements[key][preferences.locale==='fr'?0:1]:preferences.t(key)};
}
