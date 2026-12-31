"use client";
import {usePreferences} from "./preferences";
const guidance={
 create:["Préparer mon dossier","Preparing my dossier","Ajoutez une offre ou préparez un CV sans offre. Choisissez le CV, la lettre ou les deux, puis vérifiez le résultat avant de télécharger. Le modèle ATS se choisit dans la présentation du CV ; changer la mise en page ne relance pas l’IA.","Add a job offer or prepare a CV without one. Choose a CV, cover letter or both, then review before downloading. Select the ATS template in CV appearance; changing layout does not rerun AI."],
 history:["Organiser mes candidatures","Organizing applications","Ouvrez un dossier pour ses documents. Utilisez le suivi pour enregistrer un statut, vos notes et la prochaine action. Les notes et les étapes ont chacune leur bouton d’enregistrement. Les rappels sont affichés sur le site, sans e-mail automatique.","Open a dossier for its documents. Use tracking to record status, notes and your next action. Notes and status events each have their own save button. Reminders appear on this site; no automatic email is sent."],
 documents:["Retrouver mes documents","Finding documents","Chaque carte regroupe les documents d’un dossier. Ouvrir le CV ou la lettre mène directement à son aperçu. Le suivi concerne les dossiers liés à une offre. Les liens déjà partagés se gèrent séparément dans Mes liens de partage.","Each card groups a dossier’s documents. Open the CV or letter to go directly to its preview. Tracking applies to dossiers linked to an offer. Existing shared links are managed separately in My sharing links."],
} as const;
export function CandidateContextHelp({view}:{view:string}){
 const {locale}=usePreferences();const item=guidance[view as keyof typeof guidance];if(!item)return null;
 return <details className="candidate-context-help"><summary>{locale==="fr"?"Aide : "+item[0]:"Help: "+item[1]}</summary><p>{item[locale==="fr"?2:3]}</p></details>;
}
