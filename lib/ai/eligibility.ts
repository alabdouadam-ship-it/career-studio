/**
 * Shared eligibility verification rules and deterministic confirmation cleanup
 * used across `analyze_job`, `rewrite_cv`, and `generate_letter` so hiring
 * requirements, deadlines, and proof standards stay consistent everywhere.
 */
export const ELIGIBILITY_CONFIRMATION_RULE = [
  "Mandatory eligibility rule (shared across analysis, CV, and letter): extract each mandatory hiring condition, its exact deadline verbatim (for example 'au plus tard le 15 mars 2028, avant la prise de poste'), and its explicit proof standard (for example 'Une inscription à l’examen ne suffit pas').",
  "Apply three distinct states consistently: (1) confirmed held in profile -> satisfied; (2) exam registration, study, or planned sitting ONLY when the offer requires holding the certification -> NOT sufficient for eligibility, flag as unmet/unconfirmed by the exact deadline; (3) undocumented -> ask ONE direct single-clause verification question matching the exact deadline verbatim (for example 'Détiendrez-vous la certification ISTQB Foundation au plus tard le 15 mars 2028, avant la prise de poste ?').",
  "NEVER ask a compound question that equates holding a certification with scheduling or registering for an exam (never write 'ou prévoyez-vous une date de passage' or 'or do you plan to take the exam'). Never treat exam registration or an uncertain answer as proof of eligibility.",
].join(" ");

// Detects offers stating that exam registration / booking alone is not sufficient.
const REGISTRATION_INSUFFICIENT_RE =
  /(?:inscription\s+[àa]\s+l['’]examen\s+ne\s+suffit\s+pas|ne\s+suffit\s+pas\s+d['’][êe]tre\s+inscrit|registration\s+(?:alone\s+)?is\s+not\s+(?:enough|sufficient)|exam\s+booking\s+(?:alone\s+)?is\s+not\s+(?:enough|sufficient))/i;

// Detects compound clauses that soften possession into planning/scheduling an exam.
const COMPOUND_EXAM_SCHEDULE_FR_RE =
  /\s+ou\s+(?:pr[ée]voyez-vous|envisagez-vous|avez-vous\s+pr[ée]vu|comptez-vous)\s+[^?]*\??/i;
const COMPOUND_EXAM_SCHEDULE_EN_RE =
  /\s+or\s+(?:do\s+you\s+plan|are\s+you\s+planning|have\s+you\s+scheduled|do\s+you\s+intend)\s+[^?]*\??/i;

// Extracts an explicit deadline clause from the offer when present.
const OFFER_DEADLINE_FR_RE =
  /((?:au\s+plus\s+tard\s+le\s+[^.,;\n]+|avant\s+la\s+(?:prise\s+de\s+poste|signature\s+du\s+contrat)|d[èe]s\s+la\s+prise\s+de\s+poste)(?:,\s*avant\s+la\s+(?:prise\s+de\s+poste|signature\s+du\s+contrat))?)/i;
const OFFER_DEADLINE_EN_RE =
  /((?:no\s+later\s+than\s+[^.,;\n]+|before\s+(?:start\s+date|starting|signing\s+the\s+contract)|upon\s+starting)(?:,\s*before\s+(?:start\s+date|starting|signing\s+the\s+contract))?)/i;

/**
 * Deterministic post-check on AI confirmation questions:
 * When the offer states a mandatory certification/requirement (especially when
 * exam registration alone is insufficient), strips any compound "or do you plan
 * to take the exam" softening clause so a single "yes" never conflates exam
 * registration with holding the required credential by the offer deadline.
 */
export function normalizeEligibilityConfirmations(
  confirmations: string[] | undefined,
  offer: string,
  locale: "fr" | "en" = "fr",
): string[] {
  if (!confirmations?.length) return [];
  const offerText = offer.trim();
  const strictRegistrationRule = REGISTRATION_INSUFFICIENT_RE.test(offerText);
  const deadlineFr = offerText.match(OFFER_DEADLINE_FR_RE)?.[1]?.trim() ?? "";
  const deadlineEn = offerText.match(OFFER_DEADLINE_EN_RE)?.[1]?.trim() ?? "";

  return confirmations
    .map((raw) => {
      let q = raw.trim();
      if (!q) return "";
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
        q = q.replace(/^Do\s+you\s+already\s+hold\b/i, "Will you hold");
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
