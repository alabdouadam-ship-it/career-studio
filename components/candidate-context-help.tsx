"use client";
import { usePreferences } from "./preferences";
import { ContextualHelp } from "./ui/contextual-help";

const guidance: Record<string, readonly [string, string, string, string]> = {
  overview: [
    "Tableau de bord",
    "Dashboard",
    "La carte en haut vous indique la prochaine action prioritaire selon votre profil, vos candidatures et vos entretiens.",
    "The top card highlights your next priority action based on your profile, applications, and interviews.",
  ],
  profile: [
    "Mon profil",
    "My profile",
    "Complétez vos coordonnées, votre résumé, vos expériences, votre formation et vos compétences. Les rubriques facultatives ne pénalisent jamais votre taux de complétion.",
    "Complete your contact details, summary, experience, education, and skills. Optional sections never penalize your completion score.",
  ],
  experience: [
    "Expériences",
    "Experience",
    "Décrivez vos réalisations concrètes. Vous pouvez dicter une expérience à la voix ou demander une relecture IA gratuitement dans votre quota.",
    "Describe concrete achievements. You can dictate an experience by voice or request an AI review within your free quota.",
  ],
  education: [
    "Formations",
    "Education",
    "Ajoutez vos diplômes et formations pertinentes avec l’établissement et les dates.",
    "Add relevant degrees and training with the institution and dates.",
  ],
  skills: [
    "Compétences",
    "Skills",
    "Regroupez vos compétences clés par thème pour améliorer la précision de l’analyse d’offres et des CV adaptés.",
    "Group key skills by category to sharpen offer matching and tailored CVs.",
  ],
  create: [
    "Préparer mon dossier",
    "Preparing my dossier",
    "Ajoutez une offre ou préparez un CV sans offre. Choisissez le CV, la lettre ou les deux, puis vérifiez le résultat avant de télécharger. Changer la mise en page ne relance pas l’IA.",
    "Add a job offer or prepare a CV without one. Choose a CV, cover letter, or both, then review before downloading. Changing layout never reruns AI.",
  ],
  history: [
    "Mes candidatures",
    "My applications",
    "Cliquez sur les indicateurs pour filtrer par étape, utilisez le menu ⋯ pour inspecter vos documents ou archiver, et basculez en vue Kanban sur grand écran.",
    "Click the KPI pills to filter by stage, use the ⋯ menu to inspect documents or archive, and switch to Kanban view on desktop.",
  ],
  documents: [
    "Mes documents",
    "My documents",
    "Chaque ligne regroupe les documents d’un dossier. Ouvrez le dossier ou téléchargez directement en PDF ou Word depuis le menu ⋯.",
    "Each row groups a dossier’s documents. Open the dossier or download directly as PDF or Word from the ⋯ menu.",
  ],
  sharing: [
    "Documents partagés",
    "Shared documents",
    "Chaque lien partage une version figée de votre CV ou lettre. Vous pouvez révoquer l’accès ou consulter les statistiques privées à tout moment.",
    "Each link shares a frozen snapshot of your CV or letter. You can revoke access or view private stats at any time.",
  ],
  publication: [
    "Ma vitrine professionnelle",
    "Professional showcase",
    "Choisissez exactement ce qui est visible sur votre page publique. Enregistrez votre brouillon puis publiez pour mettre à jour le lien en ligne.",
    "Choose exactly what appears on your public page. Save your draft, then publish to update the live link.",
  ],
  calendar: [
    "Mes entretiens",
    "My interviews",
    "Ajoutez directement un entretien convenu, ou proposez vos créneaux via Disponibilités et Invitations. Les notes privées et résultats ne sont jamais partagés.",
    "Record an agreed interview directly, or offer slots via Availability and Invitations. Private notes and outcomes are never shared.",
  ],
};

export function CandidateContextHelp({ view }: { view: string }) {
  const { locale } = usePreferences();
  const item = guidance[view];
  if (!item) return null;
  const fr = locale === "fr";
  return <ContextualHelp title={fr ? item[0] : item[1]} body={fr ? item[2] : item[3]} align="end" />;
}
