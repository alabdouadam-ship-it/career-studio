import type { JobMatch, TailoredCv } from "./schemas.ts";
import {
  filterOfferOnlySkills,
  findUnsupportedCrossProjectClaims,
  findUnsupportedFrequencyClaims,
  formatFrenchOrdinalDate,
  guardCefrLanguageInflation,
  guardCrossCompanyExperienceLeakage,
  guardOfferAndNegatedToolClaims,
  guardTeamVsManagerEscalation,
  guardUnsupportedPercentageClaims,
  polishEnglishWording,
  preserveSummaryComparators,
} from "./content-guard.ts";
import {
  classifyEligibilityEvidence,
  credentialBoundaryRegex,
  extractOfferMandatoryCredentials,
  extractOfferOptionalOrNegatedCredentials,
  formatCredentialDeadlineForLocale,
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
  const localizedDeadline = formatCredentialDeadlineForLocale(cred, language);
  const deadlinePart = localizedDeadline ? ` ${localizedDeadline}` : "";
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

function isQuestionIncompleteForCredential(
  question: string,
  cred: OfferMandatoryCredential,
  language: "fr" | "en",
): boolean {
  const lower = question.toLowerCase();
  if (cred.registrationInsufficient) {
    const hasRegRule =
      language === "fr"
        ? /ne\s+suffit\s+pas/i.test(lower)
        : /(?:insufficient|not\s+sufficient|not\s+enough)/i.test(lower);
    if (!hasRegRule) return true;
  }
  const localizedDeadline = formatCredentialDeadlineForLocale(cred, language);
  if (localizedDeadline) {
    if (!lower.includes(localizedDeadline.toLowerCase())) return true;
  }
  if (language === "fr" && /\bby\s+\d{1,2}\s+[a-z]+\s+\d{4}\b/i.test(question)) return true;
  if (language === "en" && /\bau\s+plus\s+tard\s+le\b/i.test(question)) return true;
  return false;
}

function classifyCredentialOrAlternatives(args: {
  cred: OfferMandatoryCredential;
  profileText: string;
  credentials?: CredentialEvidenceItem[];
}): EligibilityEvidenceState {
  const names = args.cred.alternatives?.length ? args.cred.alternatives : [args.cred.name];
  let bestNonCertified: EligibilityEvidenceState = "undocumented";
  for (const candidateName of names) {
    const state = classifyEligibilityEvidence({
      profileText: args.profileText,
      credentialName: candidateName,
      credentials: args.credentials,
      registrationInsufficient: args.cred.registrationInsufficient,
      referenceDate: args.cred.deadlineIso,
    });
    if (state === "certified") return "certified";
    if (bestNonCertified === "undocumented" && state !== "undocumented") {
      bestNonCertified = state;
    }
  }
  return bestNonCertified;
}

function appendUniqueQuestions(target: string[], additions: string[], cap = 10) {
  for (const q of additions) {
    if (q && !target.includes(q) && target.length < cap) {
      target.push(q);
    }
  }
}

const CLAIMED_CRED_FR_RE =
  /\b(?:titulaire\s+de\s+(?:la\s+|l['’])?(?:certification|habilitation|dipl[ôo]me|licence)\s+|d[ée]tiens\s+(?:la\s+|l['’])?(?:certification|habilitation|dipl[ôo]me|licence)\s+|poss[èe]de\s+(?:la\s+|l['’])?(?:certification|habilitation|dipl[ôo]me|licence)\s+|certifi[ée]e?\s+(?:en\s+)?)([A-ZÀ-Ÿ0-9][A-Za-zÀ-ÿ0-9+#&/-]*(?:\s+[A-Za-zÀ-ÿ0-9+#&/-]+){0,3}?)(?=[.,;:\n!?]|$|\s+(?:depuis|en|et|pour|avec|dans)\b)/gi;

const CLAIMED_CRED_EN_RE =
  /\b(?:(?:hold(?:ing)?|possess(?:ing)?|earned|obtained|holder\s+of)\s+(?:the\s+|a\s+|an\s+)?(?:certification\s+(?:in\s+)?)?([A-Z0-9][A-Za-z0-9+#&/-]*(?:\s+[A-Za-z0-9+#&/-]+){0,3}?)\s+(?:certification|certificate|license|licence)|certified\s+(?:in\s+)?([A-Z0-9][A-Za-z0-9+#&/-]*(?:\s+[A-Za-z0-9+#&/-]+){0,3}?)|([A-Z0-9][A-Za-z0-9+#&/-]{1,20})\s+certified)\b/gi;

/**
 * Strips unverified certification possession claims from final CV/letter prose
 * (e.g. "Je suis titulaire de la certification PMP." / "I hold the PMP certification.")
 * whenever the credential is not classified as `certified` in profile/credentials.
 */
function guardUnsupportedCredentialClaims(args: {
  text: string;
  offer: string;
  profileText: string;
  credentials?: CredentialEvidenceItem[];
  language: "fr" | "en";
}): { text: string; questions: string[] } {
  if (!args.text.trim()) return { text: args.text, questions: [] };
  const mandatoryCreds = extractOfferMandatoryCredentials(args.offer);
  const sentences = args.text
    .split(/(?<=[.!?\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const kept: string[] = [];
  const questions: string[] = [];

  for (const sentence of sentences) {
    const claimedNames = new Set<string>();
    for (const re of [CLAIMED_CRED_FR_RE, CLAIMED_CRED_EN_RE]) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(sentence)) !== null) {
        const raw = (m[1] || m[2] || m[3] || "").trim();
        if (raw && raw.length >= 2) claimedNames.add(raw);
      }
    }

    let drop = false;
    for (const name of claimedNames) {
      const matchedOfferCred = mandatoryCreds.find(
        (c) =>
          credentialBoundaryRegex(c.name).test(name) ||
          (c.alternatives ?? []).some((a) => credentialBoundaryRegex(a).test(name)),
      );
      const state = matchedOfferCred
        ? classifyCredentialOrAlternatives({
            cred: matchedOfferCred,
            profileText: args.profileText,
            credentials: args.credentials,
          })
        : classifyEligibilityEvidence({
            profileText: args.profileText,
            credentialName: name,
            credentials: args.credentials,
          });

      if (state !== "certified") {
        drop = true;
        const q = matchedOfferCred
          ? buildCredentialQuestion(matchedOfferCred, state, args.language)
          : args.language === "fr"
            ? `Détiendrez-vous la certification ${name} ? Cette mention a été retirée du texte faute de preuve dans votre profil.`
            : `Do you hold the ${name} certification? This claim was removed from the text because it is not documented in your profile.`;
        if (!questions.includes(q)) questions.push(q);
      }
    }

    if (!drop) kept.push(sentence);
  }

  return { text: kept.join(" ").replace(/\s{2,}/g, " ").trim(), questions };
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
  const optOrNegCreds = extractOfferOptionalOrNegatedCredentials(offer);
  const standaloneMandatoryNames = new Set(
    mandatoryCreds.filter((c) => !c.alternatives?.length).map((c) => c.name.toLowerCase()),
  );

  // Start with existing confirmations, removing any that match negated offer credentials.
  const optionalPool = normalized.filter((q) => {
    for (const neg of optOrNegCreds.filter((o) => o.kind === "negated")) {
      if (standaloneMandatoryNames.has(neg.name.toLowerCase())) continue;
      if (credentialBoundaryRegex(neg.name).test(q)) return false;
    }
    return true;
  });

  const requiredConfirmations: string[] = [];

  for (const cred of mandatoryCreds) {
    const state = classifyCredentialOrAlternatives({
      cred,
      profileText,
      credentials,
    });
    const matchNames = cred.alternatives?.length
      ? [cred.name, ...cred.alternatives.filter((a) => !standaloneMandatoryNames.has(a.toLowerCase()))]
      : [cred.name];
    const matchesCred = (q: string) => matchNames.some((n) => credentialBoundaryRegex(n).test(q));

    if (state === "certified") {
      for (let i = optionalPool.length - 1; i >= 0; i -= 1) {
        if (matchesCred(optionalPool[i])) {
          optionalPool.splice(i, 1);
        }
      }
      continue;
    }

    const canonicalQuestion = buildCredentialQuestion(cred, state, language);
    const existingIdx = optionalPool.findIndex(matchesCred);
    if (existingIdx >= 0) {
      const existingQ = optionalPool.splice(existingIdx, 1)[0];
      requiredConfirmations.push(
        isQuestionIncompleteForCredential(existingQ, cred, language) ? canonicalQuestion : existingQ,
      );
    } else if (!requiredConfirmations.includes(canonicalQuestion)) {
      requiredConfirmations.push(canonicalQuestion);
    }
  }

  // Mandatory confirmations ALWAYS take priority over non-mandatory confirmations (cap = 10).
  const CAP = 10;
  if (requiredConfirmations.length > CAP) {
    const overflowCount = requiredConfirmations.length - (CAP - 1);
    const overflowNotice =
      language === "fr"
        ? `Vérification incomplète : ${overflowCount} autre(s) exigence(s) obligatoire(s) dépassent la limite d’affichage et doivent être vérifiées manuellement.`
        : `Incomplete review: ${overflowCount} additional mandatory requirement(s) exceed the display cap and must be verified manually.`;
    return [...requiredConfirmations.slice(0, CAP - 1), overflowNotice];
  }

  const merged = [...requiredConfirmations];
  for (const q of optionalPool) {
    if (!merged.includes(q) && merged.length < CAP) {
      merged.push(q);
    }
  }
  return merged;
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
  profileSkills?: string[];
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
      : polishEnglishWording(args.letterText);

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

  const crossProjectClaims = findUnsupportedCrossProjectClaims(text, args.experiences);
  for (const claim of crossProjectClaims) {
    const softened = claim.sentence
      .replace(/\bAcross\s+(?:all\s+(?:of\s+)?)?(?:these|all|my)\s+(?:projects|roles|positions),?\s*/i, "")
      .replace(/\bconsistently\s+/i, "")
      .replace(/\bDans\s+tous\s+mes\s+projets,?\s*/i, "")
      .replace(/\bsyst[ée]matiquement\s+/i, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    const baseSentence = softened ? softened[0].toUpperCase() + softened.slice(1) : claim.sentence;
    const fixedSentence =
      claim.supportingEmployer && baseSentence
        ? args.documentLanguage === "fr"
          ? `Chez ${claim.supportingEmployer}, ${baseSentence[0].toLowerCase()}${baseSentence.slice(1)}`
          : `At ${claim.supportingEmployer}, ${baseSentence.startsWith("I ") ? baseSentence : baseSentence[0].toLowerCase() + baseSentence.slice(1)}`
        : baseSentence;
    if (fixedSentence !== claim.sentence && text.includes(claim.sentence)) {
      text = text.replace(claim.sentence, fixedSentence);
      const toolList = claim.tools.join(", ");
      const reviewQuestion =
        args.documentLanguage === "fr"
          ? `Pouvez-vous préciser dans quel(s) poste(s) vous avez utilisé ${toolList} ? La généralisation « ${claim.phrase} » a été retirée faute de preuve sur plusieurs expériences.`
          : `Can you confirm in which specific role(s) you used ${toolList}? The broad phrasing "${claim.phrase}" was softened because those tools are only documented in one experience.`;
      if (!confirmations.includes(reviewQuestion) && confirmations.length < 10) {
        confirmations.push(reviewQuestion);
      }
    }
  }

  const teamGuard = guardTeamVsManagerEscalation(text, args.profileText, args.documentLanguage);
  text = teamGuard.text;
  appendUniqueQuestions(confirmations, teamGuard.questions);

  const pctGuard = guardUnsupportedPercentageClaims(text, args.profileText, args.documentLanguage);
  text = pctGuard.text;
  appendUniqueQuestions(confirmations, pctGuard.questions);

  const cefrGuard = guardCefrLanguageInflation(text, args.profileText, args.documentLanguage);
  text = cefrGuard.text;
  appendUniqueQuestions(confirmations, cefrGuard.questions);

  const certifiedCredNames = (args.credentials ?? [])
    .filter((c) => classifyEligibilityEvidence({ profileText: args.profileText, credentialName: c.name, credentials: args.credentials }) === "certified")
    .map((c) => c.name);
  const toolGuard = guardOfferAndNegatedToolClaims(
    text,
    args.profileText,
    [...(args.profileSkills ?? []), ...certifiedCredNames],
    args.offer,
    [],
    args.documentLanguage,
  );
  text = toolGuard.text;
  appendUniqueQuestions(confirmations, toolGuard.questions);

  const credGuard = guardUnsupportedCredentialClaims({
    text,
    offer: args.offer,
    profileText: args.profileText,
    credentials: args.credentials,
    language: args.documentLanguage,
  });
  text = credGuard.text;
  appendUniqueQuestions(confirmations, credGuard.questions);

  return { letterText: text, confirmations, strippedFrequencyClaims };
}

/**
 * Product-pipeline post-check for generated tailored CVs BEFORE saving/exporting:
 * 1) Applies unit-bound, language-aware comparator preservation to `summary`.
 * 2) Applies deterministic English wording polish when `documentLanguage === "en"`.
 * 3) Guards against team-vs-manager escalation, unverified percentages, CEFR inflation,
 *    offer-only / negated tool claims, unverified certification claims, and cross-company leakage
 *    across EVERY field separately (title, summary, experiences[], skills[]).
 * 4) Reconciles mandatory offer certifications & deadlines against structured 5-state profile evidence.
 */
export function postCheckGeneratedCv(args: {
  cv: TailoredCv;
  offer: string;
  experiences: Array<{ id?: string; role?: string; company?: string; description: string }>;
  profileText: string;
  profileSkills?: string[];
  credentials?: CredentialEvidenceItem[];
  documentLanguage: "fr" | "en";
}): TailoredCv {
  const rawSummary = preserveSummaryComparators(
    args.cv.summary,
    args.experiences,
    args.documentLanguage,
  );
  let summary = args.documentLanguage === "en" ? polishEnglishWording(rawSummary) : rawSummary;
  const confirmations = reconcileConfirmationsWithOffer(
    args.cv.confirmations,
    args.offer,
    args.profileText,
    args.credentials,
    args.documentLanguage,
  );
  const certifiedCredNames = (args.credentials ?? [])
    .filter((c) => classifyEligibilityEvidence({ profileText: args.profileText, credentialName: c.name, credentials: args.credentials }) === "certified")
    .map((c) => c.name);
  const declaredSkills = [...(args.profileSkills ?? []), ...certifiedCredNames];
  const candidateTools = args.cv.skills ?? [];

  const applyProseGuards = (input: string): string => {
    let out = input;
    const tGuard = guardTeamVsManagerEscalation(out, args.profileText, args.documentLanguage);
    out = tGuard.text;
    appendUniqueQuestions(confirmations, tGuard.questions);

    const pGuard = guardUnsupportedPercentageClaims(out, args.profileText, args.documentLanguage);
    out = pGuard.text;
    appendUniqueQuestions(confirmations, pGuard.questions);

    const cGuard = guardCefrLanguageInflation(out, args.profileText, args.documentLanguage);
    out = cGuard.text;
    appendUniqueQuestions(confirmations, cGuard.questions);

    const toolGuard = guardOfferAndNegatedToolClaims(
      out,
      args.profileText,
      declaredSkills,
      args.offer,
      candidateTools,
      args.documentLanguage,
    );
    out = toolGuard.text;
    appendUniqueQuestions(confirmations, toolGuard.questions);

    const credGuard = guardUnsupportedCredentialClaims({
      text: out,
      offer: args.offer,
      profileText: args.profileText,
      credentials: args.credentials,
      language: args.documentLanguage,
    });
    out = credGuard.text;
    appendUniqueQuestions(confirmations, credGuard.questions);
    return out;
  };

  const title = applyProseGuards(args.cv.title);
  summary = applyProseGuards(summary);

  let checkedExperiences = args.cv.experiences.map((exp) => ({
    ...exp,
    description: applyProseGuards(exp.description),
  }));

  const indexedSources = args.experiences.filter(
    (e): e is { id: string; role?: string; company?: string; description: string } =>
      typeof e.id === "string" && e.id.length > 0,
  );
  if (indexedSources.length >= 2) {
    const crossGuard = guardCrossCompanyExperienceLeakage(
      checkedExperiences,
      indexedSources,
      args.documentLanguage,
    );
    checkedExperiences = crossGuard.experiences;
    appendUniqueQuestions(confirmations, crossGuard.questions);
  }

  let checkedSkills = args.cv.skills;
  if (args.profileSkills !== undefined) {
    const skillGuard = filterOfferOnlySkills(
      args.cv.skills,
      args.profileText,
      args.profileSkills,
      args.offer,
      args.documentLanguage,
    );
    checkedSkills = skillGuard.skills;
    appendUniqueQuestions(confirmations, skillGuard.questions);
  }

  return {
    ...args.cv,
    title,
    summary,
    experiences: checkedExperiences,
    skills: checkedSkills,
    confirmations,
  };
}

/**
 * Product-pipeline post-check for `analyze_job` reports BEFORE saving:
 * - Downgrades model-hallucinated `required` checks when offer marks them preferred/optional.
 * - Removes model-hallucinated `required` checks when offer negates the requirement or when
 *   an alternative group (`A or B`) is satisfied by another certified credential (without
 *   dropping an independent standalone requirement for `A`).
 * - Merges all mandatory offer checks, sorts `required` BEFORE `preferred`, and handles >12
 *   mandatory overflow explicitly instead of silently dropping required checks.
 */
export function postCheckJobMatch(args: {
  report: JobMatch;
  offer: string;
  profileText: string;
  credentials?: CredentialEvidenceItem[];
  locale: "fr" | "en";
}): JobMatch {
  const mandatoryCreds = extractOfferMandatoryCredentials(args.offer);
  const optOrNegCreds = extractOfferOptionalOrNegatedCredentials(args.offer);
  const standaloneMandatoryNames = new Set(
    mandatoryCreds.filter((c) => !c.alternatives?.length).map((c) => c.name.toLowerCase()),
  );

  // 1. Reconcile existing model checks against optional / negated offer clauses
  const checks = [...(args.report.checks ?? [])].reduce<NonNullable<JobMatch["checks"]>>(
    (acc, item) => {
      if (item.importance === "required") {
        const negMatch = optOrNegCreds.find(
          (o) =>
            o.kind === "negated" &&
            !standaloneMandatoryNames.has(o.name.toLowerCase()) &&
            (credentialBoundaryRegex(o.name).test(item.point) ||
              credentialBoundaryRegex(o.name).test(item.question)),
        );
        if (negMatch) {
          return acc; // Drop false mandatory check on explicitly negated requirement
        }

        const optMatch = optOrNegCreds.find(
          (o) =>
            o.kind === "optional" &&
            !standaloneMandatoryNames.has(o.name.toLowerCase()) &&
            (credentialBoundaryRegex(o.name).test(item.point) ||
              credentialBoundaryRegex(o.name).test(item.question)),
        );
        if (optMatch) {
          acc.push({
            ...item,
            importance: "preferred",
            sourceQuote: item.sourceQuote || optMatch.sourceQuote,
          });
          return acc;
        }
      }
      acc.push(item);
      return acc;
    },
    [],
  );

  // 2. Reconcile all mandatory offer credentials & alternatives
  for (const cred of mandatoryCreds) {
    const state = classifyCredentialOrAlternatives({
      cred,
      profileText: args.profileText,
      credentials: args.credentials,
    });
    const matchNames = cred.alternatives?.length
      ? [cred.name, ...cred.alternatives.filter((a) => !standaloneMandatoryNames.has(a.toLowerCase()))]
      : [cred.name];
    const matchesCheck = (c: { point: string; question: string }) =>
      matchNames.some(
        (n) => credentialBoundaryRegex(n).test(c.point) || credentialBoundaryRegex(n).test(c.question),
      );

    if (state === "certified") {
      for (let i = checks.length - 1; i >= 0; i -= 1) {
        if (matchesCheck(checks[i])) {
          checks.splice(i, 1);
        }
      }
      continue;
    }

    const question = buildCredentialQuestion(cred, state, args.locale);
    const existingIdx = checks.findIndex(matchesCheck);
    if (existingIdx >= 0) {
      checks[existingIdx] = {
        ...checks[existingIdx],
        importance: "required",
        sourceQuote: checks[existingIdx].sourceQuote || cred.sourceQuote,
        question,
      };
    } else {
      checks.push({
        point: cred.name,
        question,
        importance: "required",
        sourceQuote: cred.sourceQuote,
      });
    }
  }

  // 3. Stably prioritize required BEFORE preferred and handle >12 mandatory overflow explicitly
  const requiredChecks = checks.filter((c) => c.importance === "required");
  const preferredChecks = checks.filter((c) => c.importance !== "required");
  const CAP = 12;

  let finalChecks: NonNullable<JobMatch["checks"]>;
  if (requiredChecks.length > CAP) {
    const overflowCount = requiredChecks.length - (CAP - 1);
    finalChecks = [
      ...requiredChecks.slice(0, CAP - 1),
      {
        point: args.locale === "fr" ? "Vérification incomplète" : "Incomplete review",
        question:
          args.locale === "fr"
            ? `${overflowCount} autre(s) exigence(s) obligatoire(s) dépassent la limite d’affichage (12) et doivent être vérifiées manuellement.`
            : `${overflowCount} additional mandatory requirement(s) exceed the display cap (12) and must be verified manually.`,
        importance: "required",
        sourceQuote: "",
      },
    ];
  } else {
    finalChecks = [...requiredChecks, ...preferredChecks.slice(0, CAP - requiredChecks.length)];
  }

  return {
    ...args.report,
    checks: finalChecks,
  };
}
