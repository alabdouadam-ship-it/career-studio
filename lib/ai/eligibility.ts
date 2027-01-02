/**
 * Shared eligibility verification rules, multi-deadline confirmation cleanup,
 * and structured 5-state evidence classification used across `analyze_job`,
 * `rewrite_cv`, and `generate_letter`.
 */
export const ELIGIBILITY_CONFIRMATION_RULE = [
  "Mandatory eligibility rule (shared across analysis, CV, and letter): extract each mandatory hiring condition, its exact deadline verbatim (for example 'au plus tard le 15 mars 2028, avant la prise de poste'), and its explicit proof standard (for example 'Une inscription à l’examen ne suffit pas').",
  "Apply three distinct states consistently: (1) confirmed held in profile -> satisfied; (2) exam registration, study, or planned sitting ONLY when the offer requires holding the certification -> NOT sufficient for eligibility, flag as unmet/unconfirmed by the exact deadline; (3) undocumented -> ask ONE direct single-clause verification question matching the exact deadline verbatim (for example 'Détiendrez-vous la certification ISTQB Foundation au plus tard le 15 mars 2028, avant la prise de poste ?').",
  "NEVER ask a compound question that equates holding a certification with scheduling or registering for an exam (never write 'ou prévoyez-vous une date de passage' or 'or do you plan to take the exam'). Never treat exam registration or an uncertain answer as proof of eligibility.",
].join(" ");

const REGISTRATION_INSUFFICIENT_RE =
  /(?:inscription\s+[àa]\s+l['’]examen\s+ne\s+suffit\s+pas|ne\s+suffit\s+pas\s+d['’][êe]tre\s+inscrit|(?:exam\s+)?registration\s+(?:alone\s+)?is\s+not\s+(?:enough|sufficient)|exam\s+booking\s+(?:alone\s+)?is\s+not\s+(?:enough|sufficient)|registration\s+alone\s+is\s+insufficient)/i;

const COMPOUND_EXAM_SCHEDULE_FR_RE =
  /\s+ou\s+(?:pr[ée]voyez-vous|envisagez-vous|avez-vous\s+pr[ée]vu|comptez-vous)\s+[^?]*\??/i;
const COMPOUND_EXAM_SCHEDULE_EN_RE =
  /\s+or\s+(?:do\s+you\s+plan|are\s+you\s+planning|have\s+you\s+scheduled|do\s+you\s+intend)\s+[^?]*\??/i;

const OFFER_DEADLINE_FR_RE =
  /((?:au\s+plus\s+tard\s+le\s+[^.,;\n]+|avant\s+la\s+(?:prise\s+de\s+poste|signature\s+du\s+contrat)|d[èe]s\s+la\s+prise\s+de\s+poste)(?:,\s*avant\s+la\s+(?:prise\s+de\s+poste|signature\s+du\s+contrat))?)/i;
const OFFER_DEADLINE_EN_RE =
  /((?:no\s+later\s+than\s+[^.,;\n]+|by\s+(?:[A-Z][a-z]+\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Z][a-z]+\s+\d{4})|before\s+(?:start\s+date|starting|signing\s+the\s+contract)|upon\s+starting)(?:,\s*before\s+(?:start\s+date|starting|signing\s+the\s+contract))?)/i;

const STOP_TOKENS = new Set([
  "vous", "avez", "deja", "déjà", "detenez", "détenez", "detiendrez", "détiendrez",
  "certification", "certificat", "diplome", "diplôme", "licence", "license", "permis", "obligatoire",
  "avant", "prise", "poste", "signature", "contrat", "examen", "date", "passage", "plus", "tard",
  "will", "hold", "already", "have", "before", "start", "signing", "contract", "exam", "plan",
  "pour", "avec", "dans", "cette", "votre", "the", "and", "for", "with", "that", "this",
  "is", "are", "be", "to", "of", "in", "on", "by", "or", "an", "a", "est", "de", "la", "le",
  "en", "du", "des", "un", "une", "ou", "et", "par", "required", "mandatory", "essential",
]);

const KNOWN_SHORT_ACRONYMS = new Set(["B2", "C1", "C2", "A2", "B1", "A1", "IT", "AI"]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function significantTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9+#]+/)
    .filter((t) => t.length >= 3 && !STOP_TOKENS.has(t));
}

function isValidCredentialName(raw: string): boolean {
  const cleaned = raw.trim().replace(/^[,.;:()\-–—\s]+|[,.;:()\-–—\s]+$/g, "");
  if (!cleaned) return false;
  if (/\b(?:non|pas|not|sans)\b/i.test(cleaned)) return false;
  const compact = cleaned.replace(/\s+/g, "");
  if (compact.length < 3 && !KNOWN_SHORT_ACRONYMS.has(compact.toUpperCase())) return false;
  const lower = cleaned.toLowerCase();
  if (STOP_TOKENS.has(lower)) return false;
  const words = cleaned.split(/\s+/).filter(Boolean);
  // Must contain at least one meaningful non-stopword token
  const meaningful = words.filter((w) => !STOP_TOKENS.has(w.toLowerCase()));
  if (!meaningful.length) return false;
  return true;
}

function cleanExtractedCredentialName(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:la|le|l['’]|un|une|the|a|an|of|in|en|de|du|des)\s+/i, "")
    .replace(/\s+(?:est|is|are|must|doit|required|mandatory|obligatoire|exig[ée]e?)$/i, "")
    .replace(/^[,.;:()\-–—\s]+|[,.;:()\-–—\s]+$/g, "")
    .trim();
}

const MONTH_MAP: Record<string, number> = {
  janvier: 1, january: 1, jan: 1,
  fevrier: 2, février: 2, february: 2, feb: 2,
  mars: 3, march: 3, mar: 3,
  avril: 4, april: 4, apr: 4,
  mai: 5, may: 5,
  juin: 6, june: 6, jun: 6,
  juillet: 7, july: 7, jul: 7,
  aout: 8, août: 8, august: 8, aug: 8,
  septembre: 9, september: 9, sep: 9, sept: 9,
  octobre: 10, october: 10, oct: 10,
  novembre: 11, november: 11, nov: 11,
  decembre: 12, décembre: 12, december: 12, dec: 12,
};

/** Parses a FR or EN date string (e.g. "15 March 2028", "1er septembre 2028", "2024", "2028-03-15") to ISO YYYY-MM-DD. */
export function parseLooseDateToIso(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const s = raw.trim();
  const iso = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const dmy = s.match(/\b(\d{1,2})(?:er|st|nd|rd|th)?\s+([A-Za-zÀ-ÿ]+)\s+(\d{4})\b/i);
  if (dmy) {
    const m = MONTH_MAP[dmy[2].toLowerCase()];
    if (m) return `${dmy[3]}-${String(m).padStart(2, "0")}-${String(Number(dmy[1])).padStart(2, "0")}`;
  }
  const mdy = s.match(/\b([A-Za-zÀ-ÿ]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i);
  if (mdy) {
    const m = MONTH_MAP[mdy[1].toLowerCase()];
    if (m) return `${mdy[3]}-${String(m).padStart(2, "0")}-${String(Number(mdy[2])).padStart(2, "0")}`;
  }
  const my = s.match(/\b([A-Za-zÀ-ÿ]+)\s+(\d{4})\b/i);
  if (my) {
    const m = MONTH_MAP[my[1].toLowerCase()];
    if (m) return `${my[2]}-${String(m).padStart(2, "0")}-28`;
  }
  const yearOnly = s.match(/\b(19\d{2}|20\d{2})\b/);
  if (yearOnly) return `${yearOnly[1]}-12-31`;
  return null;
}

function findMatchingOfferClause(question: string, offerText: string): string {
  const clauses = offerText
    .split(/(?<=[.!?\n;])\s+/)
    .map((c) => c.trim())
    .filter(Boolean);
  if (clauses.length <= 1) return offerText;

  const qTokens = significantTokens(question);
  if (!qTokens.length) return offerText;

  let bestClause = "";
  let bestScore = 0;
  for (const clause of clauses) {
    const normClause = clause
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    let score = 0;
    for (const token of qTokens) {
      if (normClause.includes(token)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestClause = clause;
    }
  }
  return bestScore > 0 ? bestClause : offerText;
}

/**
 * Deterministic post-check on AI confirmation questions:
 * Strips compound "or do you plan to take the exam" softening clauses and attaches
 * the exact deadline from the matching offer clause for each credential.
 */
export function normalizeEligibilityConfirmations(
  confirmations: string[] | undefined,
  offer: string,
  locale: "fr" | "en" = "fr",
): string[] {
  if (!confirmations?.length) return [];
  const offerText = offer.trim();
  const strictRegistrationRule = REGISTRATION_INSUFFICIENT_RE.test(offerText);

  return confirmations
    .map((raw) => {
      let q = raw.trim();
      if (!q) return "";
      const matchedClause = findMatchingOfferClause(q, offerText);
      const deadlineFr =
        matchedClause.match(OFFER_DEADLINE_FR_RE)?.[1]?.trim() ??
        offerText.match(OFFER_DEADLINE_FR_RE)?.[1]?.trim() ??
        "";
      const deadlineEn =
        matchedClause.match(OFFER_DEADLINE_EN_RE)?.[1]?.trim() ??
        offerText.match(OFFER_DEADLINE_EN_RE)?.[1]?.trim() ??
        "";

      const hasCompoundFr = COMPOUND_EXAM_SCHEDULE_FR_RE.test(q);
      const hasCompoundEn = COMPOUND_EXAM_SCHEDULE_EN_RE.test(q);
      if (hasCompoundFr && (strictRegistrationRule || /certif|dipl[ôo]me|licence|permis|istqb/i.test(q))) {
        q = q.replace(COMPOUND_EXAM_SCHEDULE_FR_RE, "").replace(/\?+$/, "").trim();
        q = q.replace(/^D[ée]tenez-vous\s+d[ée]j[àa](?=\s|$)/i, "Détiendrez-vous");
        if (deadlineFr && !q.toLowerCase().includes(deadlineFr.toLowerCase().slice(0, 12))) {
          q = `${q} ${deadlineFr}`;
        }
        q = `${q} ?`;
      } else if (hasCompoundEn && (strictRegistrationRule || /certif|degree|licen[cs]e|istqb/i.test(q))) {
        q = q.replace(COMPOUND_EXAM_SCHEDULE_EN_RE, "").replace(/\?+$/, "").trim();
        q = q.replace(/^Do\s+you\s+already\s+hold(?=\s|$)/i, "Will you hold");
        if (deadlineEn && !q.toLowerCase().includes(deadlineEn.toLowerCase().slice(0, 12))) {
          q = `${q} ${deadlineEn}`;
        }
        q = `${q}?`;
      } else if (strictRegistrationRule && /inscription|plan\s+to\s+take|date\s+de\s+passage/i.test(q)) {
        const suffix =
          locale === "fr"
            ? " (une simple inscription à l’examen ne suffit pas)"
            : " (exam registration alone is not sufficient)";
        if (!q.toLowerCase().includes("ne suffit pas") && !q.toLowerCase().includes("not sufficient") && !q.toLowerCase().includes("insufficient")) {
          q = `${q.replace(/\?+$/, "").trim()}${suffix}${locale === "fr" ? " ?" : "?"}`;
        }
      }
      return q;
    })
    .filter(Boolean);
}

const REGISTRATION_ONLY_RE =
  /(?:inscrit(?:e)?\s+[àa]\s+l['’]examen|inscription\s+[àa]\s+l['’]examen|en\s+cours\s+de\s+pr[ée]paration|pr[ée]voit\s+de\s+passer|registered\s+for\s+the\s+exam|exam\s+registration\s+only|preparing\s+for\s+the\s+exam|scheduled\s+to\s+take)/i;

const NEGATED_CREDENTIAL_RE =
  /(?:je\s+n['’]ai\s+pas|ne\s+d[ée]tiens?\s+pas|pas\s+encore\s+(?:obtenu|certifi[ée])|sans\s+(?:la\s+)?certification|non\s+certifi[ée]|aucune?\s+certification|do\s+not\s+(?:hold|have)|don['’]t\s+(?:hold|have)|not\s+(?:yet\s+)?certified|without\s+(?:the\s+)?certification|\bno\s+[a-z0-9]+\s+certification)/i;

const EXPIRED_CREDENTIAL_RE =
  /(?:expir[ée]e?s?|p[ée]rim[ée]e?s?|\bexpired\b|\blapsed\b|non\s+renouvel[ée]e?)/i;

const TRAINING_MENTION_RE =
  /(?:je\s+forme\b|formateur|formatrice|enseigne\b|pr[ée]pare\s+les\s+candidats|coaching|\btrain(?:s|ing)?\s+(?:candidates|students|teams|others)\b|\binstructor\b|\bteaching\b)/i;

const EXPLICIT_HOLD_FREE_TEXT_RE =
  /(?:certifications?\s*:|obtenue?|d[ée]tient|d[ée]tiens|certifi[ée]e?|titulaire|\bcertified\b|\bholds?\b|\bobtained\b|\bearned\b)/i;

export type CredentialEvidenceItem = {
  name: string;
  issuer?: string;
  type?: string;
  issueDate?: string;
  expiryDate?: string;
  notes?: string;
};

export type EligibilityEvidenceState =
  | "certified"
  | "registration_only"
  | "negated"
  | "expired"
  | "undocumented";

/** Builds a whole-word boundary regex for a full credential name (never matches substrings like "is" in "Paris"). */
export function credentialBoundaryRegex(credentialName: string): RegExp {
  const escaped = escapeRegex(credentialName.trim()).replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![A-Za-zÀ-ÿ0-9])${escaped}(?![A-Za-zÀ-ÿ0-9])`, "i");
}

/**
 * Classifies profile evidence for a mandatory certification into 5 distinct states:
 * - "certified": explicit possession confirmed (valid structured credential or explicit possession text) and not expired/negated/training/registration-only.
 * - "registration_only": exam registration/preparation only.
 * - "negated": explicit statement of not holding the credential.
 * - "expired": credential expired before referenceDate (offer deadline or today).
 * - "undocumented": absent or only mentioned in non-possession context (e.g. training others).
 */
export function classifyEligibilityEvidence(args: {
  profileText: string;
  credentialName: string;
  credentials?: CredentialEvidenceItem[];
  registrationInsufficient?: boolean;
  referenceDate?: string;
}): EligibilityEvidenceState {
  const normCred = args.credentialName.trim();
  if (!isValidCredentialName(normCred)) return "undocumented";

  const credRe = credentialBoundaryRegex(normCred);
  const refIso = parseLooseDateToIso(args.referenceDate) ?? new Date().toISOString().slice(0, 10);

  // 1. Check structured credentials first (strongest evidence)
  if (args.credentials?.length) {
    const matched = args.credentials.filter((c) => credRe.test(`${c.name} ${c.notes ?? ""}`));
    if (matched.length > 0) {
      let sawExpired = false;
      let sawRegOnly = false;
      let sawNegated = false;
      for (const item of matched) {
        const combined = `${item.name} ${item.notes ?? ""}`;
        if (NEGATED_CREDENTIAL_RE.test(combined)) { sawNegated = true; continue; }
        if (REGISTRATION_ONLY_RE.test(combined)) { sawRegOnly = true; continue; }
        if (TRAINING_MENTION_RE.test(combined)) continue;
        if (EXPIRED_CREDENTIAL_RE.test(combined)) { sawExpired = true; continue; }
        const expIso = parseLooseDateToIso(item.expiryDate);
        if (expIso && expIso < refIso) { sawExpired = true; continue; }
        return "certified";
      }
      if (sawNegated) return "negated";
      if (sawExpired) return "expired";
      if (sawRegOnly) return "registration_only";
    }
  }

  // 2. Check free-text profile evidence (strictly requiring non-training, non-expired, explicit possession)
  const normProfile = args.profileText.trim();
  if (!normProfile || !credRe.test(normProfile)) return "undocumented";

  const matchingLines = normProfile
    .split(/\n+/)
    .filter((line) => credRe.test(line));
  const combined = matchingLines.join(" ");

  if (NEGATED_CREDENTIAL_RE.test(combined)) return "negated";
  if (REGISTRATION_ONLY_RE.test(combined)) return "registration_only";
  if (EXPIRED_CREDENTIAL_RE.test(combined)) return "expired";
  if (TRAINING_MENTION_RE.test(combined)) return "undocumented";

  // Require explicit possession indicator in free text so casual mentions never suppress confirmation questions.
  if (EXPLICIT_HOLD_FREE_TEXT_RE.test(combined)) {
    return "certified";
  }
  return "undocumented";
}

export type OfferMandatoryCredential = {
  name: string;
  alternatives?: string[];
  deadline: string;
  deadlineIso?: string;
  sourceQuote: string;
  registrationInsufficient: boolean;
};

const OPTIONAL_ONLY_CLAUSE_RE =
  /\b(souhait[ée]e?s?|appr[ée]ci[ée]e?s?|serait\s+un\s+plus|est\s+un\s+plus|facultatif|facultative|optionnel(?:le)?|optional|preferred|nice\s+to\s+have|a\s+plus|bonus|desirable)\b/i;

const NEGATED_REQUIREMENT_RE =
  /\b(?:non\s+obligatoire|pas\s+obligatoire|n['’]est\s+pas\s+(?:obligatoire|requise?|exig[ée]e?|indispensable)|sans\s+obligation|not\s+(?:required|mandatory|needed|necessary|essential)|is\s+not\s+(?:required|mandatory|needed|necessary|essential)|no\s+(?:certification|certificate|license|licence|degree)\s+(?:is\s+)?(?:required|needed|mandatory))\b/i;

const MANDATORY_CLAUSE_RE =
  /\b(obligatoire|exig[ée]e?s?|requis(?:e|es)?|indispensable|imp[ée]ratif|imp[ée]rative|required|mandatory|must\s+(?:hold|have|possess)|essential)\b/i;

// Pattern 1 (Prefix noun, FR & EN): "La certification ISTQB Foundation est obligatoire..."
const PREFIX_CRED_RE =
  /(?:certification|habilitation|dipl[ôo]me|licence|certificate)\s+(?:en\s+|of\s+|in\s+)?([A-ZÀ-Ÿ0-9][A-Za-zÀ-ÿ0-9+#&/-]*(?:\s+[A-Za-zÀ-ÿ0-9+#&/-]+){0,4}?)(?=\s+(?:est\s+|is\s+)?(?:obligatoire|exig[ée]e?|indispensable|requise?|mandatory|required)\b)/gi;

// Pattern 2 (Suffix noun, EN & FR): "ISTQB Foundation certification is required by 15 March 2028"
const SUFFIX_CRED_RE =
  /(?:^|[.,;:\n]\s*|(?:a|an|the|valid)\s+)([A-ZÀ-Ÿ0-9][A-Za-zÀ-ÿ0-9+#&/-]*(?:\s+[A-Za-zÀ-ÿ0-9+#&/-]+){0,4}?)\s+(?:certification|certificate|license|licence|degree)\s+(?:is\s+|est\s+)?(?:mandatory|required|essential|obligatoire)\b/gi;

// Pattern 3 (Obligation verb): "must hold ISTQB Foundation certification" / "doit détenir la certification ISTQB Foundation"
const VERB_CRED_RE =
  /(?:must\s+(?:hold|possess)|doit\s+d[ée]tenir)\s+(?:a\s+|an\s+|the\s+|la\s+|le\s+|une?\s+)?(?:certification\s+)?([A-ZÀ-Ÿ0-9][A-Za-zÀ-ÿ0-9+#&/-]*(?:\s+[A-Za-zÀ-ÿ0-9+#&/-]+){0,4}?)(?=\s+(?:certification|certificate|by|before|au\s+plus|avant|[.,;\n]|$))/gi;

const OPT_PREFIX_CRED_RE =
  /(?:certification|habilitation|dipl[ôo]me|licence|certificate)\s+(?:en\s+|of\s+|in\s+)?([A-ZÀ-Ÿ0-9][A-Za-zÀ-ÿ0-9+#&/-]*(?:\s+[A-Za-zÀ-ÿ0-9+#&/-]+){0,4}?)(?=\s+(?:est\s+|is\s+|n['’]est\s+pas\s+|is\s+not\s+|non\s+)?(?:souhait[ée]e?|appr[ée]ci[ée]e?|facultative|optionnelle|optional|preferred|desirable|obligatoire|required|mandatory)\b)/gi;

const OPT_SUFFIX_CRED_RE =
  /(?:^|[.,;:\n]\s*|(?:a|an|the|valid)\s+)([A-ZÀ-Ÿ0-9][A-Za-zÀ-ÿ0-9+#&/-]*(?:\s+[A-Za-zÀ-ÿ0-9+#&/-]+){0,4}?)\s+(?:certification|certificate|license|licence|degree)\s+(?:(?:is|est)\s+)?(?:not\s+(?:required|mandatory)|n['’]est\s+pas\s+obligatoire|non\s+obligatoire|preferred|optional|facultative|souhait[ée]e?|appr[ée]ci[ée]e?|desirable|is\s+a\s+plus|est\s+un\s+plus)\b/gi;

function splitOfferClauses(offer: string): string[] {
  return offer
    .trim()
    .split(/(?<=[.!?\n;])\s+|,?\s+(?=(?:mais|but|cependant|however)\s+)/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

/**
 * Extracts explicitly optional/preferred or negated credentials from a job offer
 * so `postCheckJobMatch` can downgrade or remove model-hallucinated `required` flags.
 */
export function extractOfferOptionalOrNegatedCredentials(
  offer: string,
): Array<{ name: string; kind: "optional" | "negated"; sourceQuote: string }> {
  const clauses = splitOfferClauses(offer);
  const found: Array<{ name: string; kind: "optional" | "negated"; sourceQuote: string }> = [];
  const seen = new Set<string>();

  for (const clause of clauses) {
    const isNegated = NEGATED_REQUIREMENT_RE.test(clause);
    const isOptional = !isNegated && OPTIONAL_ONLY_CLAUSE_RE.test(clause) && !MANDATORY_CLAUSE_RE.test(clause);
    if (!isNegated && !isOptional) continue;

    for (const pattern of [OPT_PREFIX_CRED_RE, OPT_SUFFIX_CRED_RE]) {
      pattern.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pattern.exec(clause)) !== null) {
        const cleaned = cleanExtractedCredentialName(m[1] ?? "");
        if (!isValidCredentialName(cleaned)) continue;
        const key = `${isNegated ? "neg" : "opt"}:${cleaned.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({
          name: cleaned,
          kind: isNegated ? "negated" : "optional",
          sourceQuote: clause.slice(0, 240),
        });
      }
    }
  }
  return found;
}

/**
 * Extracts mandatory certifications/credentials from a job offer in both FR and EN
 * (supporting name before OR after "certification" and "must hold" phrasing),
 * skipping negated or optional-only clauses and keeping each credential's own
 * sentence-local deadline and locally-scoped registration-insufficient flag.
 */
export function extractOfferMandatoryCredentials(offer: string): OfferMandatoryCredential[] {
  const text = offer.trim();
  if (!text) return [];
  const clauses = splitOfferClauses(text);

  const found: OfferMandatoryCredential[] = [];
  const seen = new Set<string>();

  function clauseNamesAnyCredential(clause: string): boolean {
    return /(?:certification|habilitation|dipl[ôo]me|licence|certificate|license|degree)/i.test(clause);
  }

  for (let i = 0; i < clauses.length; i += 1) {
    const clause = clauses[i];
    const nextClause = clauses[i + 1] ?? "";
    if (NEGATED_REQUIREMENT_RE.test(clause)) {
      continue;
    }
    if (OPTIONAL_ONLY_CLAUSE_RE.test(clause) && !MANDATORY_CLAUSE_RE.test(clause)) {
      continue;
    }
    const candidates: string[] = [];

    for (const pattern of [PREFIX_CRED_RE, SUFFIX_CRED_RE, VERB_CRED_RE]) {
      pattern.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pattern.exec(clause)) !== null) {
        const cleaned = cleanExtractedCredentialName(m[1] ?? "");
        if (isValidCredentialName(cleaned)) {
          candidates.push(cleaned);
        }
      }
    }

    for (const name of candidates) {
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const altParts = name
        .split(/\s+(?:ou|or)\s+/i)
        .map((p) => cleanExtractedCredentialName(p))
        .filter((p) => isValidCredentialName(p));
      const alternatives = altParts.length >= 2 ? altParts : undefined;
      const deadline =
        clause.match(OFFER_DEADLINE_FR_RE)?.[1]?.trim() ??
        clause.match(OFFER_DEADLINE_EN_RE)?.[1]?.trim() ??
        "";
      const deadlineIso = parseLooseDateToIso(deadline) ?? undefined;
      // Scope registrationInsufficient strictly to this clause OR the immediately following
      // sentence ONLY when that following sentence does not introduce a different credential.
      const nextAppliesHere =
        REGISTRATION_INSUFFICIENT_RE.test(nextClause) && !clauseNamesAnyCredential(nextClause);
      const regInsufficient = REGISTRATION_INSUFFICIENT_RE.test(clause) || nextAppliesHere;

      found.push({
        name,
        ...(alternatives ? { alternatives } : {}),
        deadline,
        deadlineIso,
        sourceQuote: clause.slice(0, 240),
        registrationInsufficient: regInsufficient,
      });
    }
  }
  return found;
}

const FR_MONTH_NAMES = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];
const EN_MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function formatIsoDateForLocale(iso: string, language: "fr" | "en"): string | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return null;
  if (language === "fr") {
    const dayStr = day === 1 ? "1er" : String(day);
    return `${dayStr} ${FR_MONTH_NAMES[monthIdx]} ${year}`;
  }
  return `${day} ${EN_MONTH_NAMES[monthIdx]} ${year}`;
}

/**
 * Formats an extracted credential deadline in the target document/UI language
 * using `deadlineIso` whenever available so FR questions never embed raw EN
 * deadlines ("by 15 March 2028") and EN questions never embed raw FR deadlines.
 */
export function formatCredentialDeadlineForLocale(
  cred: Pick<OfferMandatoryCredential, "deadline" | "deadlineIso">,
  language: "fr" | "en",
): string {
  const raw = (cred.deadline ?? "").trim();
  const hasBeforeStart = /prise\s+de\s+poste|start\s+date|before\s+starting/i.test(raw);
  const hasBeforeSigning = /signature\s+du\s+contrat|signing\s+the\s+contract/i.test(raw);
  const formattedDate = cred.deadlineIso ? formatIsoDateForLocale(cred.deadlineIso, language) : null;

  if (language === "fr") {
    const suffix = hasBeforeStart
      ? ", avant la prise de poste"
      : hasBeforeSigning
        ? ", avant la signature du contrat"
        : "";
    if (formattedDate) return `au plus tard le ${formattedDate}${suffix}`;
    if (hasBeforeStart) return "avant la prise de poste";
    if (hasBeforeSigning) return "avant la signature du contrat";
    return raw;
  }

  const suffix = hasBeforeStart
    ? ", before start date"
    : hasBeforeSigning
      ? ", before signing the contract"
      : "";
  if (formattedDate) return `by ${formattedDate}${suffix}`;
  if (hasBeforeStart) return "before start date";
  if (hasBeforeSigning) return "before signing the contract";
  return raw;
}
