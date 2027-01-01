import type { JobMatch, TailoredCv } from "./schemas.ts";
import {
  findUnsupportedFrequencyClaims,
  formatFrenchOrdinalDate,
  preserveSummaryComparators,
} from "./content-guard.ts";
import {
  classifyEligibilityEvidence,
  credentialBoundaryRegex,
  extractOfferMandatoryCredentials,
  normalizeEligibilityConfirmations,
  type CredentialEvidenceItem,
  type EligibilityEvidenceState,
  type OfferMandatoryCredential,
} from "./eligibility.ts";

function buildCredentialQuestion(
  cred: OfferMandatoryCredential,
  state: Exclude<EligibilityEvidenceState, "certified">,
  language: "fr" | "en",
): string {
  const deadlinePart = cred.deadline ? ` ${cred.deadline}` : "";
  const hasCertWord = /(?:certification|certificate|habilitation|dipl[ôo]me|licence|license)/i.test(cred.name);

  if (language === "en") {
    const label = hasCertWord ? cred.name : `${cred.name} certification`;
    if (state === "expired") {
      return `Your ${label} appears expired: will you hold a valid ${label}${deadlinePart}?`;
    }
    if (cred.registrationInsufficient) {
      return `Will you hold ${label}${deadlinePart}? Exam registration alone is insufficient.`;
    }
    return `Will you hold ${label}${deadlinePart}?`;
  }

  const label = hasCertWord ? cred.name : `la certification ${cred.name}`;
  if (state === "expired") {
    return `Votre ${cred.name} semble expirée : détiendrez-vous ${label} en cours de validité${deadlinePart} ?`;
  }
  if (cred.registrationInsufficient) {
    return `Détiendrez-vous ${label}${deadlinePart} ? Une simple inscription à l’examen ne suffit pas.`;
  }
  return `Détiendrez-vous ${label}${deadlinePart} ?`;
}

function reconcileConfirmationsWithOffer(
  existing: string[] | undefined,
  offer: string,
  profileText: string,
  credentials: CredentialEvidenceItem[] | undefined,
  language: "fr" | "en",
): string[] {
  const normalized = normalizeEligibilityConfirmations(existing, offer, language);
  const mandatoryCreds = extractOfferMandatoryCredentials(offer);
  if (!mandatoryCreds.length) return normalized;

  const result = [...normalized];
  for (const cred of mandatoryCreds) {
    const state = classifyEligibilityEvidence({
      profileText,
      credentialName: cred.name,
      credentials,
      registrationInsufficient: cred.registrationInsufficient,
      referenceDate: cred.deadlineIso,
    });
    const credRe = credentialBoundaryRegex(cred.name);
    const alreadyMentioned = result.some((q) => credRe.test(q));
    if (state === "certified") {
      // ONLY remove an existing question when we have a high-confidence FULL-NAME match on a certified credential.
      for (let i = result.length - 1; i >= 0; i -= 1) {
        if (credRe.test(result[i])) {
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
 * 2) Prevents unsupported cross-role / cross-clause daily frequency claims by removing ONLY
 *    the unverified frequency adverb (without inventing a replacement fact) and adding a review question.
 * 3) Reconciles mandatory offer certifications & deadlines against structured 5-state profile evidence.
 */
export function postCheckGeneratedLetter(args: {
  letterText: string;
  confirmations?: string[];
  offer: string;
  experiences: Array<{ role?: string; company?: string; description: string }>;
  profileText: string;
  credentials?: CredentialEvidenceItem[];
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
    args.credentials,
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
 * 2) Reconciles mandatory offer certifications & deadlines against structured 5-state profile evidence.
 */
export function postCheckGeneratedCv(args: {
  cv: TailoredCv;
  offer: string;
  experiences: Array<{ description: string }>;
  profileText: string;
  credentials?: CredentialEvidenceItem[];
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
    args.credentials,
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
 * expired, or registration-only remains explicitly flagged in `checks` with
 * `importance: "required"` and its exact offer `sourceQuote`.
 * NEVER drops a model-generated check unless a full-name certified match exists.
 */
export function postCheckJobMatch(args: {
  report: JobMatch;
  offer: string;
  profileText: string;
  credentials?: CredentialEvidenceItem[];
  locale: "fr" | "en";
}): JobMatch {
  const mandatoryCreds = extractOfferMandatoryCredentials(args.offer);
  if (!mandatoryCreds.length) return args.report;

  const checks = [...(args.report.checks ?? [])];
  for (const cred of mandatoryCreds) {
    const state = classifyEligibilityEvidence({
      profileText: args.profileText,
      credentialName: cred.name,
      credentials: args.credentials,
      registrationInsufficient: cred.registrationInsufficient,
      referenceDate: cred.deadlineIso,
    });
    const credRe = credentialBoundaryRegex(cred.name);
    const existingIdx = checks.findIndex(
      (c) => credRe.test(c.point) || credRe.test(c.question),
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
