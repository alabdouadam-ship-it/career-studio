import type { PointPack } from "./packs-shared";
export type { PointPack } from "./packs-shared";

export const ACTIONS = {
  interview_report: ["Rédiger ou régénérer un compte rendu d’entretien", "Draft or regenerate an interview debrief"],
  recruiter_draft_job: ["Rédiger ou réviser une offre", "Draft or revise a job advertisement"],
  recruiter_match_cv: ["Comparer un CV à une offre", "Compare a CV against a job"],
  analyze_job: ["Analyser une offre", "Analyze an offer"],
  rewrite_cv: ["Générer ou régénérer un CV", "Generate or regenerate a CV"],
  generate_letter: ["Générer ou régénérer une lettre", "Generate or regenerate a letter"],
  extract_profile: ["Extraire un profil depuis un CV", "Extract a profile from a CV"],
  prepare_interview: ["Préparer un entretien", "Prepare for an interview"],
  structure_experience: ["Préparer une expérience depuis un texte", "Prepare an experience from text"],
  regenerate_experience: ["Régénérer la proposition d’expérience", "Regenerate the experience proposal"],
  review_experience: ["Revoir une expérience avec l’IA", "Review an experience with AI"],
  contextualize_transcript: ["Corriger et clarifier un texte", "Clean up and clarify text"],
  transcribe: ["Transcrire et contextualiser un audio (5 min maximum)", "Transcribe and contextualize audio (up to 5 min)"],
} as const;
export type PointAction = keyof typeof ACTIONS;
export function actionLabel(action: string, locale: string) {
  return ACTIONS[action as PointAction]?.[locale === "en" ? 1 : 0] ?? action;
}
export type VoiceFreeQuota = {
  welcomeSeconds: number;
  purchasedSeconds: number;
  totalSeconds: number;
  usedSeconds: number;
  remainingSeconds: number;
  pointsPerMinute?: number;
};
export type Wallet = {
  userId: string; balance: number; reserved: number; welcomeSeen: boolean; welcomePoints: number; enabled: boolean; admin: boolean;
  paymentsEnabled?: boolean;
  paymentsMode?: "live" | "test" | "off";
  voiceFree?: VoiceFreeQuota;
  lots: { id: string; source: string; original: number; remaining: number; expires_at: string }[];
  history: { id: number; kind: string; amount: number; description: string; created_at: string; operation_id: string | null }[];
  prices: Record<PointAction, number>;
  packs: PointPack[];
  policy: { welcome: number; validity_days: number; purchased_validity_days?: number };
};
export function packFreeVoiceMinutes(points: number): number {
  return Number.isFinite(points) && points > 0 ? Math.floor(points / 10) : 0;
}
export function packFullCyclesEstimate(points: number, cycleCost = 40): number {
  return Number.isFinite(points) && points > 0 && Number.isFinite(cycleCost) && cycleCost > 0
    ? Math.floor(points / cycleCost)
    : 0;
}
export function packValueSummary(points: number, locale: string, cycleCost = 40): string {
  const cycles = packFullCyclesEstimate(points, cycleCost);
  if (cycles <= 0) return "";
  if (locale === "fr") {
    return cycles === 1
      ? "≈ 1 candidature complète (analyse + CV + lettre + entretien)"
      : `≈ ${cycles} candidatures complètes`;
  }
  return cycles === 1
    ? "≈ 1 full application (fit + CV + letter + interview)"
    : `≈ ${cycles} full applications`;
}
export function effectiveActionPrice(action: PointAction, wallet: Pick<Wallet, "prices" | "voiceFree">): number {
  if (action === "transcribe" && (wallet.voiceFree?.remainingSeconds ?? 0) > 0) return 0;
  return wallet.prices[action];
}
export function formatVoiceMinutes(seconds: number, locale: string): string {
  const mins = seconds > 0 ? Math.ceil(seconds / 60) : 0;
  return locale === "fr" ? `${mins} min` : `${mins} min`;
}
