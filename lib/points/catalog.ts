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
  maxSeconds?: number;
  purchasedSeconds: number;
  earnedSeconds?: number;
  spentPoints?: number;
  totalSeconds: number;
  usedSeconds: number;
  remainingSeconds: number;
  pointsPerMinute?: number;
  paidPointsPerMinute?: number;
  hasPurchased?: boolean;
  dailyLimitSeconds?: number;
};
export type FairUseQuota = {
  extractProfileUsed24h?: number;
  extractProfileLimit24h?: number;
  extractProfileUsed30d: number;
  extractProfileLimit30d: number;
  structureExperienceUsed30d: number;
  structureExperienceLimit30d: number;
  reviewExperienceUsed30d: number;
  reviewExperienceLimit30d: number;
  freeRegenerationsPerExperience: number;
};
export type WalletPurchaseSummary = {
  sessionId: string;
  purchaseRef: string;
  packId: string;
  points: number;
  amountCents: number;
  currency: string;
  createdAt: string;
  status: string;
  hasContract: boolean;
};

export type Wallet = {
  userId: string; balance: number; reserved: number; welcomeSeen: boolean; welcomePoints: number; enabled: boolean; admin: boolean;
  paymentsEnabled?: boolean;
  paymentsMode?: "live" | "test" | "off";
  termsVersion?: string;
  withdrawalPolicyMode?: "digital_content_waiver" | "withdrawal_14_days";
  purchases?: WalletPurchaseSummary[];
  voiceFree?: VoiceFreeQuota;
  fairUse?: FairUseQuota;
  lots: { id: string; source: string; original: number; remaining: number; expires_at: string }[];
  history: { id: number; kind: string; amount: number; description: string; created_at: string; operation_id: string | null }[];
  prices: Record<PointAction, number>;
  packs: PointPack[];
  policy: { welcome: number; validity_days: number; purchased_validity_days?: number };
};
/** Maximum accumulated free voice minutes (300 min = 5 h). */
export const MAX_FREE_VOICE_MINUTES = 300;
export const MAX_FREE_VOICE_SECONDS = MAX_FREE_VOICE_MINUTES * 60;
/** Every 2 points spent earns 1 free voice minute (= +5 min per 10 points spent), capped at 300 min max. */
export function packFreeVoiceMinutes(points: number): number {
  return Number.isFinite(points) && points > 0 ? Math.min(MAX_FREE_VOICE_MINUTES, Math.floor(points / 2)) : 0;
}
export function transcribeMinutesForSeconds(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 1;
  return Math.max(1, Math.min(5, Math.ceil(seconds / 60)));
}
export function packFullCyclesEstimate(points: number, cycleCost = 30): number {
  return Number.isFinite(points) && points > 0 && Number.isFinite(cycleCost) && cycleCost > 0
    ? Math.floor(points / cycleCost)
    : 0;
}
export function packValueSummary(points: number, locale: string, cycleCost = 30): string {
  const cycles = packFullCyclesEstimate(points, cycleCost);
  if (cycles <= 0) return "";
  if (locale === "fr") {
    return cycles === 1
      ? "1 candidature complète (analyse + CV + lettre)"
      : `Jusqu’à ${cycles} candidatures complètes`;
  }
  return cycles === 1
    ? "1 complete application (analysis + CV + letter)"
    : `Up to ${cycles} complete applications`;
}
export function effectiveActionPrice(
  action: PointAction,
  wallet: Pick<Wallet, "prices" | "voiceFree" | "fairUse">,
  options?: { durationSeconds?: number; regenerationCount?: number },
): number {
  if (action === "transcribe") {
    if ((wallet.voiceFree?.remainingSeconds ?? 0) > 0) return 0;
    const perMinute = wallet.prices.transcribe ?? wallet.voiceFree?.paidPointsPerMinute ?? 1;
    return transcribeMinutesForSeconds(options?.durationSeconds ?? 60) * perMinute;
  }
  if (action === "extract_profile" && wallet.fairUse) {
    const used24h = wallet.fairUse.extractProfileUsed24h ?? 0;
    const limit24h = wallet.fairUse.extractProfileLimit24h ?? 3;
    const used30d = wallet.fairUse.extractProfileUsed30d ?? 0;
    const limit30d = wallet.fairUse.extractProfileLimit30d ?? 15;
    if (used24h < limit24h && used30d < limit30d) return 0;
    return wallet.prices.extract_profile ?? 25;
  }
  if (action === "structure_experience" && wallet.fairUse) {
    const used30d = wallet.fairUse.structureExperienceUsed30d ?? 0;
    const limit30d = wallet.fairUse.structureExperienceLimit30d ?? 30;
    if (used30d < limit30d) return 0;
    return wallet.prices.structure_experience ?? 5;
  }
  if (action === "review_experience" && wallet.fairUse) {
    const used30d = wallet.fairUse.reviewExperienceUsed30d ?? 0;
    const limit30d = wallet.fairUse.reviewExperienceLimit30d ?? 30;
    if (used30d < limit30d) return 0;
    return wallet.prices.review_experience ?? 3;
  }
  if (action === "regenerate_experience") {
    const freeLimit = wallet.fairUse?.freeRegenerationsPerExperience ?? 3;
    if (typeof options?.regenerationCount === "number" && options.regenerationCount < freeLimit) {
      return 0;
    }
    return wallet.prices.regenerate_experience;
  }
  return wallet.prices[action];
}
export function formatVoiceMinutes(seconds: number, locale: string): string {
  const totalMins = seconds > 0 ? Math.ceil(seconds / 60) : 0;
  if (totalMins >= 60) {
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    if (mins === 0) return locale === "fr" ? `${hours} h` : `${hours} h`;
    return locale === "fr" ? `${hours} h ${mins} min` : `${hours} h ${mins} min`;
  }
  return `${totalMins} min`;
}

export type PointCostBadge = {
  label: string;
  title: string;
  tone: "free" | "normal" | "insufficient";
};

/**
 * Formats an action's point cost with balance and lot-source awareness:
 * - "offerts / free credits" ONLY when every active lot is non-purchased and balance covers the cost.
 * - "solde X après / X left after" once the user holds any purchased points.
 * - "solde insuffisant / insufficient balance" before clicking when balance < total.
 */
export function formatPointCostBadge(params: {
  total: number;
  balance: number;
  lots: Wallet["lots"];
  locale: string;
}): PointCostBadge {
  const fr = params.locale === "fr";
  const { total, balance, lots } = params;
  if (total === 0) {
    return { label: fr ? "Gratuit" : "Free", title: "", tone: "free" };
  }
  if (balance < total) {
    const missing = total - balance;
    return {
      label: fr ? `${total} pts · solde insuffisant` : `${total} pts · insufficient balance`,
      title: fr
        ? `Solde actuel : ${balance} points (il manque ${missing} point${missing > 1 ? "s" : ""})`
        : `Current balance: ${balance} points (${missing} more needed)`,
      tone: "insufficient",
    };
  }
  const after = balance - total;
  const activeLots = lots.filter((lot) => lot.remaining > 0);
  const hasPurchasedActiveLot = activeLots.some((lot) => lot.source.startsWith("purchase"));
  const onlyFreeActiveLots = activeLots.length > 0 && !hasPurchasedActiveLot;
  if (onlyFreeActiveLots) {
    return {
      label: fr ? `${total} pts · offerts` : `${total} pts · free credits`,
      title: fr
        ? `Inclus dans vos points offerts (il vous restera ${after} points)`
        : `Included in your free points (${after} points left after)`,
      tone: "free",
    };
  }
  return {
    label: fr ? `${total} pts · solde ${after} après` : `${total} pts · ${after} left after`,
    title: fr
      ? `Solde actuel : ${balance} points → ${after} après cette action`
      : `Current balance: ${balance} points → ${after} after this action`,
    tone: "normal",
  };
}
