/**
 * Shared eligibility verification rules, multi-deadline confirmation cleanup,
 * and evidence classification used across `analyze_job`, `rewrite_cv`, and `generate_letter`.
 */
export const ELIGIBILITY_CONFIRMATION_RULE = [
  "Mandatory eligibility rule (shared across analysis, CV, and letter): extract each mandatory hiring condition, its exact deadline verbatim (for example 'au plus tard le 15 mars 2028, avant la prise de poste'), and its explicit proof standard (for example 'Une inscription à l’examen ne suffit pas').",
  "Apply three distinct states consistently: (1) confirmed held in profile -> satisfied; (2) exam registration, study, or planned sitting ONLY when the offer requires holding the certification -> NOT sufficient for eligibility, flag as unmet/unconfirmed by the exact deadline; (3) undocumented -> ask ONE direct single-clause verification question matching the exact deadline verbatim (for example 'Détiendrez-vous la certification ISTQB Foundation au plus tard le 15 mars 2028, avant la prise de poste ?').",
  "NEVER ask a compound question that equates holding a certification with scheduling or registering for an exam (never write 'ou prévoyez-vous une date de passage' or 'or do you plan to take the exam'). Never treat exam registration or an uncertain answer as proof of eligibility.",
].join(" ");

const REGISTRATION_INSUFFICIENT_RE =
  /(?:inscription\s+[àa]\s+l['’]examen\s+ne\s+suffit\s+pas|ne\s+suffit\s+pas\s+d['’][êe]tre\s+inscrit|registration\s+(?:alone\s+)?is\s+not\s+(?:enough|sufficient)|exam\s+booking\s+(?:alone\s+)?is\s+not\s+(?:enough|sufficient))/i;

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
  "certification", "certificat", "diplome", "diplôme", "licence", "permis", "obligatoire",
  "avant", "prise", "poste", "signature", "contrat", "examen", "date", "passage", "plus", "tard",
  "will", "hold", "already", "have", "before", "start", "signing", "contract", "exam", "plan",
  "pour", "avec", "dans", "cette", "votre", "the", "and", "for", "with", "that", "this",
]);

function significantTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9+#]+/)
    .filter((t) => t.length >= 3 && !STOP_TOKENS.has(t));
}

/**
 * Matches a confirmation question to the specific offer clause/sentence that
 * mentions the same credential or requirement, so offers with multiple
 * certifications and multiple deadlines preserve each credential's own deadline.
 */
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
        if (!q.toLowerCase().includes("ne suffit pas") && !q.toLowerCase().includes("not sufficient")) {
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

export type EligibilityEvidenceState =
  | "certified"
  | "registration_only"
  | "negated"
  | "undocumented";

/**
 * Classifies profile evidence for a mandatory certification into 4 distinct states:
 * - "certified": profile documents holding the certification (not negated, not merely registered).
 * - "registration_only": profile only mentions exam registration/preparation (NOT sufficient when offer rejects registration alone).
 * - "negated": profile explicitly states the candidate does NOT hold the certification.
 * - "undocumented": credential is not mentioned in the supplied profile.
 */
export function classifyEligibilityEvidence(args: {
  profileText: string;
  credentialName: string;
  registrationInsufficient?: boolean;
}): EligibilityEvidenceState {
  const normProfile = args.profileText.trim();
  const normCred = args.credentialName.trim();
  if (!normProfile || !normCred) return "undocumented";

  const credRe = new RegExp(normCred.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  if (!credRe.test(normProfile)) return "undocumented";

  const matchingLines = normProfile
    .split(/\n+/)
    .filter((line) => credRe.test(line));
  const combined = matchingLines.join(" ");
  if (NEGATED_CREDENTIAL_RE.test(combined)) {
    return "negated";
  }
  if (REGISTRATION_ONLY_RE.test(combined)) {
    return "registration_only";
  }
  return "certified";
}

export type OfferMandatoryCredential = {
  name: string;
  deadline: string;
  sourceQuote: string;
  registrationInsufficient: boolean;
};

const MANDATORY_CRED_CLAUSE_RE =
  /(?:certification|habilitation|dipl[ôo]me|licence|degree|certificate)\s+([A-Za-zÀ-ÿ0-9+#&/-]+(?:\s+[A-Za-zÀ-ÿ0-9+#&/-]+){0,3}?)(?=\s+(?:est\s+)?(?:obligatoire|exig[ée]e?|indispensable|requise?|mandatory|required)\b)/gi;

/**
 * Extracts mandatory certifications/credentials from a job offer together with
 * each credential's own sentence-local deadline and registration-sufficiency rule.
 */
export function extractOfferMandatoryCredentials(offer: string): OfferMandatoryCredential[] {
  const text = offer.trim();
  if (!text) return [];
  const clauses = text
    .split(/(?<=[.!?\n;])\s+/)
    .map((c) => c.trim())
    .filter(Boolean);
  const globalRegInsufficient = REGISTRATION_INSUFFICIENT_RE.test(text);
  const found: OfferMandatoryCredential[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < clauses.length; i += 1) {
    const clause = clauses[i];
    const nextClause = clauses[i + 1] ?? "";
    MANDATORY_CRED_CLAUSE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = MANDATORY_CRED_CLAUSE_RE.exec(clause)) !== null) {
      const name = m[1].trim();
      const key = name.toLowerCase();
      if (!name || seen.has(key)) continue;
      seen.add(key);
      const deadline =
        clause.match(OFFER_DEADLINE_FR_RE)?.[1]?.trim() ??
        clause.match(OFFER_DEADLINE_EN_RE)?.[1]?.trim() ??
        "";
      const regInsufficient =
        REGISTRATION_INSUFFICIENT_RE.test(clause) ||
        REGISTRATION_INSUFFICIENT_RE.test(nextClause) ||
        globalRegInsufficient;
      found.push({
        name,
        deadline,
        sourceQuote: clause.slice(0, 240),
        registrationInsufficient: regInsufficient,
      });
    }
  }
  return found;
}
