import type { JobMatch, TailoredCv } from "./schemas.ts";
import {
  findUnsupportedFrequencyClaims,
  formatFrenchOrdinalDate,
  preserveSummaryComparators,
} from "./content-guard.ts";
import {
  classifyEligibilityEvidence,
  extractOfferMandatoryCredentials,
  normalizeEligibilityConfirmations,
  type OfferMandatoryCredential,
} from "./eligibility.ts";

function buildCredentialQuestion(
  cred: OfferMandatoryCredential,
  state: "registration_only" | "negated" | "undocumented",
  language: "fr" | "en",
): string {
  const deadlinePart = cred.deadline ? ` ${cred.deadline}` : "";
  if (language === "en") {
    if (state === "registration_only" && cred.registrationInsufficient) {
      return `Exam registration alone is not sufficient: will you hold ${cred.name}${deadlinePart}?`;
    }
    return `Will you hold ${cred.name}${deadlinePart}?`;
  }
  if (state === "registration_only" && cred.registrationInsufficient) {
    return `Une simple inscription ne suffit pas : détiendrez-vous la certification ${cred.name}${deadlinePart} ?`;
  }
  return `Détiendrez-vous la certification ${cred.name}${deadlinePart} ?`;
}

function reconcileConfirmationsWithOffer(
  existing: string[] | undefined,
  offer: string,
  profileText: string,
  language: "fr" | "en",
): string[] {
  const normalized = normalizeEligibilityConfirmations(existing, offer, language);
  const credentials = extractOfferMandatoryCredentials(offer);
  if (!credentials.length) return normalized;

  const result = [...normalized];
  for (const cred of credentials) {
    const state = classifyEligibilityEvidence({
      profileText,
      credentialName: cred.name,
      registrationInsufficient: cred.registrationInsufficient,
    });
    const credLower = cred.name.toLowerCase();
    const alreadyMentioned = result.some((q) => q.toLowerCase().includes(credLower));
    if (state === "certified") {
      // Remove redundant missing-credential questions when the profile already confirms possession.
      for (let i = result.length - 1; i >= 0; i -= 1) {
        if (result[i].toLowerCase().includes(credLower)) {
          result.splice(i, 1);
        }
      }
      continue;
    }
    if (!alreadyMentioned && result.length < 10) {
      result.push(buildCredentialQuestion(cred, state, language));
    }
  }
  return result;
}

function stripFrequencyAdverbFromSentence(sentence: string, frequency: string): string {
  const escaped = frequency.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return sentence
    .replace(new RegExp(`\\s*\\b${escaped}\\b\\s*`, "i"), " ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;!?])/g, "$1")
    .trim();
}

/**
 * Product-pipeline post-check for generated motivation letters BEFORE saving/exporting:
 * 1) Formats French "1er" ordinal dates deterministically.
 * 2) Prevents unsupported cross-role daily frequency claims (e.g. "quotidiennement des requêtes SQL"
 *    when daily frequency only exists in a different role) by removing ONLY the unverified frequency
 *    adverb (without inventing a replacement fact) and adding a review question.
 * 3) Reconciles mandatory offer certifications & deadlines against 4-state profile evidence.
 */
export function postCheckGeneratedLetter(args: {
  letterText: string;
  confirmations?: string[];
  offer: string;
  experiences: Array<{ role?: string; company?: string; description: string }>;
  profileText: string;
  documentLanguage: "fr" | "en";
}): {
  letterText: string;
  confirmations: string[];
  strippedFrequencyClaims: Array<{ tool: string; frequency: string }>;
} {
  let text =
    args.documentLanguage === "fr"
      ? formatFrenchOrdinalDate(args.letterText)
      : args.letterText;

  const confirmations = reconcileConfirmationsWithOffer(
    args.confirmations,
    args.offer,
    args.profileText,
    args.documentLanguage,
  );

  const unsupported = findUnsupportedFrequencyClaims(text, args.experiences);
  const strippedFrequencyClaims: Array<{ tool: string; frequency: string }> = [];

  for (const item of unsupported) {
    const cleaned = stripFrequencyAdverbFromSentence(item.sentence, item.frequency);
    if (cleaned !== item.sentence && text.includes(item.sentence)) {
      text = text.replace(item.sentence, cleaned);
      strippedFrequencyClaims.push({ tool: item.tool, frequency: item.frequency });
      const reviewQuestion =
        args.documentLanguage === "fr"
          ? `Pouvez-vous confirmer la fréquence réelle de votre pratique (${item.tool}) ? Le terme « ${item.frequency} » a été retiré faute de preuve dans l’expérience concernée.`
          : `Can you confirm how frequently you used ${item.tool}? The word "${item.frequency}" was removed because it was not documented in that specific experience.`;
      if (!confirmations.includes(reviewQuestion) && confirmations.length < 10) {
        confirmations.push(reviewQuestion);
      }
    }
  }

  return { letterText: text, confirmations, strippedFrequencyClaims };
}

/**
 * Product-pipeline post-check for generated tailored CVs BEFORE saving/exporting:
 * 1) Applies unit-bound, language-aware comparator preservation to `summary`.
 * 2) Reconciles mandatory offer certifications & deadlines against 4-state profile evidence.
 */
export function postCheckGeneratedCv(args: {
  cv: TailoredCv;
  offer: string;
  experiences: Array<{ description: string }>;
  profileText: string;
  documentLanguage: "fr" | "en";
}): TailoredCv {
  const summary = preserveSummaryComparators(
    args.cv.summary,
    args.experiences,
    args.documentLanguage,
  );
  const confirmations = reconcileConfirmationsWithOffer(
    args.cv.confirmations,
    args.offer,
    args.profileText,
    args.documentLanguage,
  );
  return {
    ...args.cv,
    summary,
    confirmations,
  };
}

/**
 * Product-pipeline post-check for `analyze_job` reports BEFORE saving:
 * Ensures every mandatory offer certification that is undocumented, negated,
 * or registration-only (when registration alone is insufficient) remains explicitly
 * flagged in `checks` with `importance: "required"` and its exact offer `sourceQuote`.
 */
export function postCheckJobMatch(args: {
  report: JobMatch;
  offer: string;
  profileText: string;
  locale: "fr" | "en";
}): JobMatch {
  const credentials = extractOfferMandatoryCredentials(args.offer);
  if (!credentials.length) return args.report;

  const checks = [...(args.report.checks ?? [])];
  for (const cred of credentials) {
    const state = classifyEligibilityEvidence({
      profileText: args.profileText,
      credentialName: cred.name,
      registrationInsufficient: cred.registrationInsufficient,
    });
    const credLower = cred.name.toLowerCase();
    const existingIdx = checks.findIndex(
      (c) => c.point.toLowerCase().includes(credLower) || c.question.toLowerCase().includes(credLower),
    );
    if (state === "certified") {
      if (existingIdx >= 0) checks.splice(existingIdx, 1);
      continue;
    }
    const question = buildCredentialQuestion(cred, state, args.locale);
    if (existingIdx >= 0) {
      checks[existingIdx] = {
        ...checks[existingIdx],
        importance: "required",
        sourceQuote: checks[existingIdx].sourceQuote || cred.sourceQuote,
        question,
      };
    } else if (checks.length < 12) {
      checks.push({
        point: cred.name,
        question,
        importance: "required",
        sourceQuote: cred.sourceQuote,
      });
    }
  }

  return {
    ...args.report,
    checks,
  };
}
