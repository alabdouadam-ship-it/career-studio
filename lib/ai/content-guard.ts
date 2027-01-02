/**
 * Deterministic editorial & factual-grounding guards for generated CVs and motivation letters.
 */

const FRENCH_MONTHS =
  "(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre)";

const LE_1_MONTH_RE = new RegExp(`\\b([Ll]e)\\s+1\\s+(${FRENCH_MONTHS})\\b`, "gi");
const LINE_START_1_MONTH_RE = new RegExp(`(^|\\n)(\\s*)1\\s+(${FRENCH_MONTHS})\\b`, "gi");

/**
 * Deterministically formats the 1st day of a month in French as "1er"
 * (e.g. "le 1 janvier 2027" -> "le 1er janvier 2027") without altering other dates.
 */
export function formatFrenchOrdinalDate(text: string): string {
  return text
    .replace(LE_1_MONTH_RE, "$1 1er $2")
    .replace(LINE_START_1_MONTH_RE, "$1$21er $3");
}

type ComparatorKind = "gt" | "gte" | "lt" | "approx";

function normalizeComparatorKind(raw: string): ComparatorKind {
  const s = raw.toLowerCase().trim();
  if (s === "plus de" || s === "more than" || s === "over" || s === ">") return "gt";
  if (s === "au moins" || s === "at least" || s === "≥") return "gte";
  if (s === "moins de" || s === "fewer than" || s === "less than" || s === "under" || s === "<") return "lt";
  return "approx";
}

function renderComparator(kind: ComparatorKind, language: "fr" | "en"): string {
  if (language === "en") {
    switch (kind) {
      case "gt": return "more than";
      case "gte": return "at least";
      case "lt": return "fewer than";
      case "approx": return "around";
    }
  }
  switch (kind) {
    case "gt": return "plus de";
    case "gte": return "au moins";
    case "lt": return "moins de";
    case "approx": return "environ";
  }
}

function canonicalUnitFamily(rawUnit: string): string {
  const u = rawUnit
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z€$£]+/g, "");
  if (!u) return "";
  if (["utilisateurs", "utilisateur", "personnes", "personne", "clients", "client", "users", "user", "people", "customers", "customer", "abonnes", "abonne", "subscribers"].includes(u)) {
    return "users";
  }
  if (["euros", "euro", "eur", "€", "dollars", "dollar", "usd", "$", "£", "gbp", "k€", "m€"].includes(u)) {
    return "currency";
  }
  if (["requetes", "requete", "demandes", "demande", "tickets", "ticket", "requests", "request", "appels", "calls"].includes(u)) {
    return "requests";
  }
  if (["projets", "projet", "projects", "project"].includes(u)) return "projects";
  if (["employes", "employe", "collaborateurs", "collaborateur", "salaries", "employees", "employee", "staff"].includes(u)) {
    return "staff";
  }
  if (["pays", "countries", "country"].includes(u)) return "countries";
  if (["entreprises", "entreprise", "societes", "societe", "companies", "company"].includes(u)) return "companies";
  if (["ans", "an", "annees", "annee", "years", "year"].includes(u)) return "years";
  if (["commandes", "commande", "orders", "order"].includes(u)) return "orders";
  if (["colis", "parcels", "parcel", "packages", "package"].includes(u)) return "parcels";
  // Fallback to normalized stem (strip trailing plural 's')
  return u.length > 3 && u.endsWith("s") ? u.slice(0, -1) : u;
}

const NUMBER_WITH_UNIT_RE =
  /(?:(plus\s+de|au\s+moins|moins\s+de|pr[èe]s\s+de|environ|more\s+than|over|at\s+least|fewer\s+than|less\s+than|under|nearly|around|[><≥≤])\s*)?(\d[\d\s\u00a0.,]*\d|\d+)\s+(?:d['’]\s*)?([A-Za-zÀ-ÿ€$£]+)/gi;

const PRECEDING_COMPARATOR_RE =
  /(?:plus\s+de|au\s+moins|moins\s+de|pr[èe]s\s+de|environ|more\s+than|over|at\s+least|fewer\s+than|less\s+than|under|nearly|around|[><≥≤])\s*$/i;

function normalizeDigits(num: string): string {
  return num.replace(/[\s\u00a0.,]/g, "");
}

/**
 * Unit-bound, language-aware, idempotent comparator preservation:
 * Restores a numeric comparator (e.g. "plus de 70 000 utilisateurs" -> "more than 70,000 users" in EN)
 * ONLY when:
 * 1) The number in `summary` is immediately followed by a unit in the SAME canonical unit family
 *    as the comparator occurrence in `experiences[]` (so "Budget de 70 000 euros" is NEVER touched
 *    by "plus de 70 000 utilisateurs").
 * 2) The same `(number, unitFamily)` is unambiguous (not also listed as an exact figure or with
 *    a conflicting comparator in `experiences[]`).
 * 3) No comparator already precedes the number in `summary` (100% idempotent).
 */
export function preserveSummaryComparators(
  summary: string,
  experiences: Array<{ description: string }>,
  documentLanguage: "fr" | "en" = "fr",
): string {
  if (!summary.trim() || !experiences.length) return summary;

  const comparatorByKey = new Map<string, ComparatorKind | "ambiguous">();
  const exactKeys = new Set<string>();

  for (const exp of experiences) {
    NUMBER_WITH_UNIT_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = NUMBER_WITH_UNIT_RE.exec(exp.description)) !== null) {
      const rawComp = m[1]?.trim() ?? "";
      const digits = normalizeDigits(m[2]);
      const unitFamily = canonicalUnitFamily(m[3]);
      if (digits.length < 2 || !unitFamily) continue;
      const key = `${digits}:${unitFamily}`;
      if (rawComp) {
        const kind = normalizeComparatorKind(rawComp);
        const prev = comparatorByKey.get(key);
        if (!prev) comparatorByKey.set(key, kind);
        else if (prev !== kind) comparatorByKey.set(key, "ambiguous");
      } else {
        exactKeys.add(key);
      }
    }
  }

  if (!comparatorByKey.size) return summary;

  NUMBER_WITH_UNIT_RE.lastIndex = 0;
  return summary.replace(
    NUMBER_WITH_UNIT_RE,
    (fullMatch, existingComp: string | undefined, numText: string, unitText: string, offset: number, whole: string) => {
      if (existingComp) return fullMatch;
      const before = whole.slice(Math.max(0, offset - 24), offset);
      if (PRECEDING_COMPARATOR_RE.test(before)) return fullMatch;
      const digits = normalizeDigits(numText);
      const unitFamily = canonicalUnitFamily(unitText);
      const key = `${digits}:${unitFamily}`;
      if (exactKeys.has(key)) return fullMatch;
      const kind = comparatorByKey.get(key);
      if (!kind || kind === "ambiguous") return fullMatch;
      return `${renderComparator(kind, documentLanguage)} ${fullMatch}`;
    },
  );
}

const DAILY_FREQ_RE =
  /\b(quotidiennement|quotidien(?:ne|s|nes)?|chaque\s+jour|tous\s+les\s+jours|daily|every\s+day)\b/i;

const CONFLICTING_LOWER_FREQ_RE =
  /\b(mensuel(?:le|les|s)?|hebdomadaire|ponctuel(?:le|les|s)?|occasionnel(?:le|les|s)?|parfois|monthly|weekly|occasionally|sometimes|ad\s+hoc|periodic(?:ally)?)\b/i;

const AUDIT_TOOLS = [
  "SQL",
  "Python",
  "C++",
  "Java",
  "TypeScript",
  "JavaScript",
  "React",
  "Kubernetes",
  "Docker",
  "Git",
  "Jira",
  "tests unitaires",
  "unit tests",
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sentenceNamesCompany(sentence: string, company: string): boolean {
  const clean = company.trim();
  if (clean.length < 2) return false;
  const re = new RegExp(`(?<![A-Za-zÀ-ÿ0-9])${escapeRegex(clean)}(?![A-Za-zÀ-ÿ0-9])`, "i");
  return re.test(sentence);
}

function experienceHasSingleClauseDailyProof(
  exp: { description: string },
  toolRe: RegExp,
): boolean {
  const clauses = exp.description
    .split(/(?<=[.!?\n;])\s+|\n+/)
    .map((c) => c.trim())
    .filter(Boolean);
  return clauses.some(
    (clause) =>
      toolRe.test(clause) &&
      DAILY_FREQ_RE.test(clause) &&
      !CONFLICTING_LOWER_FREQ_RE.test(clause),
  );
}

/**
 * Paragraph-scoped, clause-level, and company-aware audit for daily-frequency claims
 * attached to a specific tool/duty:
 * 1) Tracks active employer(s) across sentences within the same paragraph so
 *    "I worked at Alpha. I used SQL daily." stays bound to Alpha.
 * 2) Within the bound employer(s), requires a SINGLE clause containing BOTH the tool
 *    and a daily marker WITHOUT a conflicting lower frequency ("mensuelles" / "monthly").
 * 3) When a paragraph names NO employer at all, rejects unattributed daily claims if
 *    different experiences conflict or mention the tool without daily proof.
 */
export function findUnsupportedFrequencyClaims(
  letterText: string,
  experiences: Array<{ role?: string; company?: string; description: string }>,
): Array<{ tool: string; frequency: string; sentence: string }> {
  const findings: Array<{ tool: string; frequency: string; sentence: string }> = [];
  const paragraphs = letterText.split(/\n\s*\n+/);

  for (const paragraph of paragraphs) {
    const sentences = paragraph
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    let paragraphEmployers: typeof experiences = [];

    for (const sentence of sentences) {
      const namedEmployers = experiences.filter(
        (exp) => exp.company && sentenceNamesCompany(sentence, exp.company),
      );
      if (namedEmployers.length > 0) {
        paragraphEmployers = namedEmployers;
      }

      const freqMatch = sentence.match(DAILY_FREQ_RE);
      if (!freqMatch) continue;

      for (const tool of AUDIT_TOOLS) {
        const toolRe = new RegExp(`(?<![a-z0-9])${escapeRegex(tool)}(?![a-z0-9])`, "i");
        if (!toolRe.test(sentence)) continue;

        let supported = false;
        if (paragraphEmployers.length > 0) {
          supported = paragraphEmployers.some((exp) =>
            experienceHasSingleClauseDailyProof(exp, toolRe),
          );
        } else {
          const expsWithTool = experiences.filter((exp) => toolRe.test(exp.description));
          const hasDailyProof = expsWithTool.some((exp) =>
            experienceHasSingleClauseDailyProof(exp, toolRe),
          );
          const hasConflictingOrNonDaily = expsWithTool.some(
            (exp) => !experienceHasSingleClauseDailyProof(exp, toolRe),
          );
          supported = hasDailyProof && !hasConflictingOrNonDaily;
        }

        if (!supported) {
          findings.push({ tool, frequency: freqMatch[1], sentence });
        }
      }
    }
  }
  return findings;
}

const CROSS_PROJECT_GENERALIZER_RE =
  /\b(across\s+(?:all\s+(?:of\s+)?)?(?:these|all|my)\s+(?:projects|roles|positions)|consistently\s+(?:used|applied|worked\s+with)|dans\s+tous\s+mes\s+projets|syst[ée]matiquement\s+utilis[ée])\b/i;

/**
 * Flags sentences claiming a tool was used "across these/all projects" or "consistently"
 * when profile experiences only document that tool in a single employer/role.
 */
export function findUnsupportedCrossProjectClaims(
  text: string,
  experiences: Array<{ role?: string; company?: string; description: string }>,
): Array<{ tools: string[]; phrase: string; sentence: string; supportingEmployer?: string }> {
  if (experiences.length < 2) return [];
  const findings: Array<{ tools: string[]; phrase: string; sentence: string; supportingEmployer?: string }> = [];
  const sentences = text
    .split(/(?<=[.!?\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const sentence of sentences) {
    const genMatch = sentence.match(CROSS_PROJECT_GENERALIZER_RE);
    if (!genMatch) continue;
    const overstatedTools: string[] = [];
    const supportingCompanies = new Set<string>();
    for (const tool of AUDIT_TOOLS) {
      const toolRe = new RegExp(`(?<![a-z0-9])${escapeRegex(tool)}(?![a-z0-9])`, "i");
      if (!toolRe.test(sentence)) continue;
      const matchingExps = experiences.filter((exp) =>
        toolRe.test(`${exp.role ?? ""} ${exp.description}`),
      );
      if (matchingExps.length < 2) {
        overstatedTools.push(tool);
        if (matchingExps.length === 1 && matchingExps[0].company?.trim()) {
          supportingCompanies.add(matchingExps[0].company.trim());
        } else {
          supportingCompanies.add("__none__");
        }
      }
    }
    if (overstatedTools.length > 0) {
      const supportingEmployer =
        supportingCompanies.size === 1 && !supportingCompanies.has("__none__")
          ? Array.from(supportingCompanies)[0]
          : undefined;
      findings.push({ tools: overstatedTools, phrase: genMatch[1], sentence, supportingEmployer });
    }
  }
  return findings;
}

/**
 * Deterministic English wording polish for generated CVs and letters:
 * softens unverified external-proof adjectives and awkward Franglais calques
 * without altering any factual claim, metric, or proper noun.
 */
export function polishEnglishWording(text: string): string {
  return text
    .replace(/\bverified expertise\b/gi, "experience")
    .replace(/\bconfirmed experience\b/gi, "experience")
    .replace(/\ba solution utilized by\b/gi, "software used by")
    .replace(/\bsolution utilized by\b/gi, "software used by")
    .replace(/\bevolutive maintenance\b/gi, "feature enhancements and maintenance")
    .replace(/\bcall detail records collection\b/gi, "the collection of call detail records")
    .replace(/\b([A-ZÀ-Ÿ][A-Za-zÀ-ÿ0-9&.-]+)\s+par\s+([A-ZÀ-Ÿ][A-Za-zÀ-ÿ0-9&.-]+)\b/g, "$1 through $2")
    .replace(/\bDuring my mission with\b/gi, "While working with");
}

function normalizeForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const MANAGER_HEADCOUNT_RE =
  /\b(managed|led|supervised|directed|headed|dirig[ée]|manag[ée]|encadr[ée]|pilot[ée])\s+(?:a\s+team\s+of\s+|une\s+[ée]quipe\s+de\s+)?(\d{1,3})\s+(employees|people|engineers|developers|staff|members|personnes|collaborateurs|employ[ée]s|membres|salari[ée]s)\b/gi;

function splitDraftSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function joinCleanedSentences(sentences: string[]): string {
  return sentences
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;!?])/g, "$1")
    .trim();
}

/**
 * Prevents contributor-to-manager escalation (e.g. "contributed within a team of 12"
 * turning into "managed 12 employees") AND removes completely undocumented headcount
 * management claims (e.g. profile "Customer support." + draft "I managed 12 employees.").
 */
export function guardTeamVsManagerEscalation(
  text: string,
  profileText: string,
  language: "fr" | "en",
): { text: string; questions: string[] } {
  if (!text.trim() || !profileText.trim()) return { text, questions: [] };
  const questions: string[] = [];
  const normProfile = normalizeForMatch(profileText);

  const keptSentences: string[] = [];
  for (const sentence of splitDraftSentences(text)) {
    MANAGER_HEADCOUNT_RE.lastIndex = 0;
    if (!MANAGER_HEADCOUNT_RE.test(sentence)) {
      keptSentences.push(sentence);
      continue;
    }

    let dropSentence = false;
    MANAGER_HEADCOUNT_RE.lastIndex = 0;
    const updatedSentence = sentence.replace(
      MANAGER_HEADCOUNT_RE,
      (fullMatch, _verb: string, count: string, noun: string) => {
        const contributorInProfile = new RegExp(
          `(?:equipe\\s+de\\s+${count}|team\\s+of\\s+${count}|${count}[-\\s]+person\\s+team|${count}\\s+(?:personnes|membres|collaborateurs|employees|people|members))`,
          "i",
        ).test(normProfile);
        const hasManagementProof = new RegExp(
          `(?:managed|led|supervised|directed|headed|dirige|manage|encadre)[^.\\n]{0,40}\\b${count}\\b`,
          "i",
        ).test(normProfile);

        if (hasManagementProof) {
          return fullMatch;
        }

        if (contributorInProfile) {
          const q =
            language === "fr"
              ? `Avez-vous managé directement ${count} personnes, ou contribué au sein d’une équipe de ${count} ? La formulation a été ramenée au rôle de contributeur faute de preuve d’encadrement.`
              : `Did you directly manage ${count} people, or contribute within a team of ${count}? The wording was softened to a team-contributor role because management was not documented.`;
          if (!questions.includes(q)) questions.push(q);
          return language === "fr"
            ? `contribué au sein d’une équipe de ${count} ${noun}`
            : `contributed within a team of ${count} ${noun}`;
        }

        // Neither management proof nor a team of that size exists in profile -> strip claim entirely.
        dropSentence = true;
        const q =
          language === "fr"
            ? `Avez-vous encadré ${count} ${noun} ? Cette affirmation a été retirée faute de preuve d’encadrement dans votre profil.`
            : `Did you manage ${count} ${noun}? This claim was removed because no management experience or team size appears in your profile.`;
        if (!questions.includes(q)) questions.push(q);
        return "";
      },
    );

    if (!dropSentence && updatedSentence.trim()) {
      keptSentences.push(updatedSentence.trim());
    }
  }

  return { text: joinCleanedSentences(keptSentences), questions };
}

const PERCENT_CLAIM_RE =
  /(?:(?:by|de|d['’]|à|a|of|up\s+to|jusqu['’]à)\s*)?[+-]?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*%/gi;

const DIRECTION_UP_RE =
  /\b(increas(?:ed|ing|e)|boost(?:ed|ing|s)?|grew|grow(?:ing|th)?|improv(?:ed|ing|e)|rais(?:ed|ing|e)|lift(?:ed|ing)?|expand(?:ed|ing)?|augment[ée]e?s?|am[ée]lior[ée]e?s?|accru[es]?|hauss[ée]e?s?|progress[ée])\b/i;

const DIRECTION_DOWN_RE =
  /\b(reduc(?:ed|ing|e)|cut(?:ting)?|decreas(?:ed|ing|e)|lower(?:ed|ing)?|dropp(?:ed|ing)|sav(?:ed|ing)|r[ée]duit[es]?|diminu[ée]e?s?|baiss[ée]e?s?|[ée]conomis[ée]e?s?)\b/i;

const GENERIC_METRIC_STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "over", "under", "about", "more", "than",
  "was", "were", "have", "has", "had", "been", "being", "are", "our", "your", "their", "its", "my",
  "les", "des", "une", "pour", "avec", "dans", "sur", "par", "plus", "moins", "mon", "mes", "nos", "vos",
  "qui", "que", "est", "sont", "ete", "avoir", "fait", "tout", "tous", "cette", "cet", "aux", "du",
  "increased", "increase", "boosted", "grew", "improved", "reduced", "decreased", "lowered", "spent",
  "augmente", "ameliore", "reduit", "diminue", "baisse", "passe", "consacre", "percent", "pourcent",
  "team", "work", "worked", "role", "company", "alpha", "project", "projects", "equipe", "poste",
]);

function extractMetricTokens(clause: string): Set<string> {
  const tokens = normalizeForMatch(clause)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t) && !GENERIC_METRIC_STOPWORDS.has(t));
  return new Set(tokens.map((t) => (t.length > 5 && t.endsWith("s") ? t.slice(0, -1) : t)));
}

function clauseDirection(clause: string): "up" | "down" | "none" {
  if (DIRECTION_UP_RE.test(clause)) return "up";
  if (DIRECTION_DOWN_RE.test(clause)) return "down";
  return "none";
}

/**
 * Context-bound percentage & achievement guard:
 * - Matches a percentage ONLY when the same number appears in a profile clause with compatible
 *   metric/domain keywords AND compatible direction (so "30% of my time on calls" never justifies
 *   "increased sales by 30%").
 * - When a percentage is unsupported:
 *   - If the underlying achievement/metric IS documented in the profile (e.g. "Increased sales" without %),
 *     strips ONLY the unverified percentage and preserves the documented achievement.
 *   - If the underlying achievement/metric is NOT documented in the profile, removes the ENTIRE
 *     unsupported achievement clause so no fabricated claim ("I increased sales.") remains.
 */
export function guardUnsupportedPercentageClaims(
  text: string,
  profileText: string,
  language: "fr" | "en",
): { text: string; questions: string[] } {
  if (!text.trim() || !profileText.trim()) return { text, questions: [] };

  const profileSentences = splitDraftSentences(profileText);
  const profilePercentClauses: Array<{
    num: string;
    tokens: Set<string>;
    dir: "up" | "down" | "none";
  }> = [];

  for (const ps of profileSentences) {
    const scanRe = /(\d{1,3}(?:[.,]\d{1,2})?)\s*%/g;
    let m: RegExpExecArray | null;
    while ((m = scanRe.exec(ps)) !== null) {
      profilePercentClauses.push({
        num: m[1].replace(",", "."),
        tokens: extractMetricTokens(ps),
        dir: clauseDirection(ps),
      });
    }
  }

  const allProfileTokens = extractMetricTokens(profileText);
  const questions: string[] = [];
  const keptSentences: string[] = [];

  for (const sentence of splitDraftSentences(text)) {
    PERCENT_CLAIM_RE.lastIndex = 0;
    if (!PERCENT_CLAIM_RE.test(sentence)) {
      keptSentences.push(sentence);
      continue;
    }

    const sentTokens = extractMetricTokens(sentence);
    const sentDir = clauseDirection(sentence);
    let hasUnsupported = false;
    const unsupportedNums: string[] = [];

    PERCENT_CLAIM_RE.lastIndex = 0;
    const strippedSentence = sentence
      .replace(PERCENT_CLAIM_RE, (fullMatch, num: string) => {
        const normalized = num.replace(",", ".");
        const matchingProfile = profilePercentClauses.some((pc) => {
          if (pc.num !== normalized) return false;
          if (sentDir !== "none" && pc.dir !== sentDir) return false;
          if (sentTokens.size === 0) return true;
          for (const tok of sentTokens) {
            if (pc.tokens.has(tok)) return true;
          }
          return false;
        });

        if (matchingProfile) return fullMatch;
        hasUnsupported = true;
        unsupportedNums.push(num);
        return "";
      })
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.;!?])/g, "$1")
      .trim();

    if (!hasUnsupported) {
      keptSentences.push(sentence);
      continue;
    }

    // Check if the underlying achievement/metric itself is supported in profileText
    const remainingTokens = extractMetricTokens(strippedSentence);
    let metricSupportedInProfile = remainingTokens.size > 0;
    if (remainingTokens.size > 0) {
      metricSupportedInProfile = false;
      for (const tok of remainingTokens) {
        if (allProfileTokens.has(tok)) {
          metricSupportedInProfile = true;
          break;
        }
      }
    }

    const numLabel = unsupportedNums[0] ?? "";
    if (metricSupportedInProfile) {
      // Keep the documented achievement without the unverified percentage
      keptSentences.push(strippedSentence);
      const q =
        language === "fr"
          ? `Pouvez-vous confirmer le pourcentage « ${numLabel} % » ? Ce chiffre a été retiré faute de source dans votre profil.`
          : `Can you confirm the "${numLabel}%" figure? It was removed because no matching metric percentage appears in your profile.`;
      if (!questions.includes(q)) questions.push(q);
    } else {
      // Neither the percentage nor the underlying achievement metric is documented -> drop the whole sentence
      const q =
        language === "fr"
          ? `Pouvez-vous confirmer le résultat chiffré (« ${numLabel} % ») ? Cette affirmation a été retirée faute de preuve dans votre profil.`
          : `Can you confirm the quantified achievement ("${numLabel}%")? This claim was removed because neither the achievement nor the percentage appears in your profile.`;
      if (!questions.includes(q)) questions.push(q);
    }
  }

  return { text: joinCleanedSentences(keptSentences), questions };
}

const NEGATED_TERM_RE =
  /\b(?:never\s+(?:used|worked\s+with|handled|managed|learned)|have\s+not\s+used|haven['’]t\s+used|do\s+not\s+(?:use|know|have)|don['’]t\s+(?:use|know|have)|no\s+experience\s+(?:with|in)|lack(?:ing)?\s+experience\s+(?:with|in)|not\s+(?:proficient|familiar|experienced)\s+(?:with|in)|jamais\s+utilis[ée]|n['’]ai\s+jamais|aucune\s+exp[ée]rience|ne\s+ma[îi]trise\s+pas|sans\s+exp[ée]rience|pas\s+utilis[ée]|ne\s+connais\s+pas|ne\s+poss[èe]de\s+pas)\b/i;

/** Returns true when `term` is explicitly negated in at least one sentence of `profileText`. */
export function isTermNegatedInProfile(term: string, profileText: string): boolean {
  const norm = normalizeForMatch(term);
  if (norm.length < 2 || !profileText.trim()) return false;
  const tokenRe = new RegExp(`(?<![a-z0-9])${escapeRegex(norm)}(?![a-z0-9])`, "i");
  for (const sentence of splitDraftSentences(profileText)) {
    const normSent = normalizeForMatch(sentence);
    if (tokenRe.test(normSent) && NEGATED_TERM_RE.test(sentence)) {
      return true;
    }
  }
  return false;
}

/**
 * Removes offer-only OR explicitly negated skills from `tailoredCv.skills` that have zero
 * positive support in the candidate's declared `profileSkills` or `profileText`.
 */
export function filterOfferOnlySkills(
  skills: string[],
  profileText: string,
  profileSkills: string[],
  offerText: string,
  language: "fr" | "en",
): { skills: string[]; questions: string[] } {
  if (!skills.length || (!profileText.trim() && !profileSkills.length)) {
    return { skills, questions: [] };
  }
  const normProfile = normalizeForMatch(`${profileText}\n${profileSkills.join("\n")}`);
  const normProfileSkills = new Set(profileSkills.map((s) => normalizeForMatch(s)).filter(Boolean));
  const normOffer = normalizeForMatch(offerText);
  const kept: string[] = [];
  const questions: string[] = [];

  for (const skill of skills) {
    const clean = skill.trim();
    if (!clean) continue;
    const norm = normalizeForMatch(clean);
    const tokenRe = new RegExp(`(?<![a-z0-9])${escapeRegex(norm)}(?![a-z0-9])`, "i");
    const negated = isTermNegatedInProfile(clean, profileText);
    const inDeclared = normProfileSkills.has(norm);
    const inProfileText = !negated && norm.length >= 2 && tokenRe.test(normProfile);

    if (!negated && (inDeclared || inProfileText)) {
      kept.push(clean);
      continue;
    }
    if ((normOffer && tokenRe.test(normOffer)) || negated) {
      const q =
        language === "fr"
          ? `L’offre mentionne « ${clean} » : maîtrisez-vous cette compétence ? Elle a été retirée du CV faute de preuve dans votre profil.`
          : `The offer mentions "${clean}": do you have this skill? It was removed from the CV because it is not positively documented in your profile.`;
      if (!questions.includes(q)) questions.push(q);
    }
  }

  return { skills: kept, questions };
}

const OFFER_TOOL_REQUIREMENT_RE =
  /\b([A-Z][A-Za-z0-9+#.-]{1,24})\s+(?:required|mandatory|preferred|essential|obligatoire|requis(?:e)?|exig[ée]e?|souhait[ée]e?)\b/g;

const OFFER_GENERIC_WORDS = new Set([
  "certification", "certificate", "degree", "diploma", "experience", "skills", "knowledge",
  "english", "french", "german", "spanish", "arabic", "candidate", "team", "work", "role",
  "position", "company", "client", "customer", "support", "service", "management", "sales",
  "obligatoire", "souhaitee", "requis", "requise", "experience", "competences",
]);

/**
 * Strips prose proficiency/usage claims in CV/letter body for any tool or skill that is
 * explicitly negated in `profileText` (e.g. "I have never used Salesforce") OR mentioned
 * in `offerText`/`candidateTerms` without positive support in `profileText` or `profileSkills`.
 */
export function guardOfferAndNegatedToolClaims(
  text: string,
  profileText: string,
  profileSkills: string[],
  offerText: string,
  candidateTerms: string[],
  language: "fr" | "en",
): { text: string; questions: string[] } {
  if (!text.trim()) return { text, questions: [] };

  const normProfileSkills = new Set(profileSkills.map((s) => normalizeForMatch(s)).filter(Boolean));
  const normProfile = normalizeForMatch(profileText);

  const termsToCheck = new Map<string, string>(); // norm -> display
  for (const t of candidateTerms) {
    const clean = t.trim();
    const norm = normalizeForMatch(clean);
    if (norm.length >= 2 && !OFFER_GENERIC_WORDS.has(norm)) {
      termsToCheck.set(norm, clean);
    }
  }
  OFFER_TOOL_REQUIREMENT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = OFFER_TOOL_REQUIREMENT_RE.exec(offerText)) !== null) {
    const clean = m[1].trim();
    const norm = normalizeForMatch(clean);
    if (norm.length >= 2 && !OFFER_GENERIC_WORDS.has(norm)) {
      termsToCheck.set(norm, clean);
    }
  }
  // Also extract capitalized tool names from negated sentences in profileText
  for (const ps of splitDraftSentences(profileText)) {
    if (!NEGATED_TERM_RE.test(ps)) continue;
    const capRe = /\b([A-Z][A-Za-z0-9+#.-]{2,24})\b/g;
    let cm: RegExpExecArray | null;
    while ((cm = capRe.exec(ps)) !== null) {
      const clean = cm[1].trim();
      const norm = normalizeForMatch(clean);
      if (norm.length >= 2 && !OFFER_GENERIC_WORDS.has(norm)) {
        termsToCheck.set(norm, clean);
      }
    }
  }

  const forbidden: Array<{ norm: string; display: string; re: RegExp }> = [];
  for (const [norm, display] of termsToCheck.entries()) {
    const tokenRe = new RegExp(`(?<![a-z0-9])${escapeRegex(norm)}(?![a-z0-9])`, "i");
    const negated = isTermNegatedInProfile(display, profileText);
    const inDeclared = normProfileSkills.has(norm);
    const inProfileText = !negated && tokenRe.test(normProfile);
    if (negated || (!inDeclared && !inProfileText)) {
      forbidden.push({ norm, display, re: tokenRe });
    }
  }

  if (!forbidden.length) return { text, questions: [] };

  const questions: string[] = [];
  const keptSentences: string[] = [];

  for (const sentence of splitDraftSentences(text)) {
    const normSent = normalizeForMatch(sentence);
    const hit = forbidden.find((f) => f.re.test(normSent));
    if (!hit) {
      keptSentences.push(sentence);
      continue;
    }
    const q =
      language === "fr"
        ? `Avez-vous une expérience avérée avec « ${hit.display} » ? Cette mention a été retirée faute de preuve positive dans votre profil.`
        : `Do you have verified experience with "${hit.display}"? This claim was removed because it is not positively documented in your profile.`;
    if (!questions.includes(q)) questions.push(q);
  }

  return { text: joinCleanedSentences(keptSentences), questions };
}

const CEFR_RANK: Record<string, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };
const CEFR_LANG_GROUPS: Array<{ key: string; labelFr: string; labelEn: string; re: string }> = [
  { key: "fr", labelFr: "français", labelEn: "French", re: "fran[cç]ais|french" },
  { key: "en", labelFr: "anglais", labelEn: "English", re: "anglais|english" },
  { key: "es", labelFr: "espagnol", labelEn: "Spanish", re: "espagnol|spanish" },
  { key: "de", labelFr: "allemand", labelEn: "German", re: "allemand|german" },
  { key: "ar", labelFr: "arabe", labelEn: "Arabic", re: "arabe|arabic" },
];

/**
 * Prevents CEFR language level inflation (e.g. "Français B1" -> "Français C1")
 * AND removes undocumented language CEFR claims (e.g. profile "Customer support."
 * + draft "I am fluent in German C2.").
 */
export function guardCefrLanguageInflation(
  text: string,
  profileText: string,
  language: "fr" | "en",
): { text: string; questions: string[] } {
  if (!text.trim() || !profileText.trim()) return { text, questions: [] };
  const questions: string[] = [];
  const keptSentences: string[] = [];

  for (const sentence of splitDraftSentences(text)) {
    let current = sentence;
    let dropSentence = false;

    for (const lang of CEFR_LANG_GROUPS) {
      const claimRe = new RegExp(
        `((?:${lang.re})[^.\\n,;]{0,20}\\b)(A1|A2|B1|B2|C1|C2)\\b|\\b(A1|A2|B1|B2|C1|C2)(\\b[^.\\n,;]{0,20}(?:${lang.re}))`,
        "gi",
      );
      if (!claimRe.test(current)) continue;

      const profileLevelRe = new RegExp(
        `(?:${lang.re})[^.\\n,;]{0,20}\\b(A1|A2|B1|B2|C1|C2)\\b|\\b(A1|A2|B1|B2|C1|C2)\\b[^.\\n,;]{0,20}(?:${lang.re})`,
        "gi",
      );
      const documentedLevels: string[] = [];
      let m: RegExpExecArray | null;
      while ((m = profileLevelRe.exec(profileText)) !== null) {
        const lvl = (m[1] || m[2] || "").toUpperCase();
        if (lvl && CEFR_RANK[lvl]) documentedLevels.push(lvl);
      }

      if (documentedLevels.length > 0) {
        const maxDocLevel = documentedLevels.sort((a, b) => CEFR_RANK[b] - CEFR_RANK[a])[0];
        const maxRank = CEFR_RANK[maxDocLevel];
        claimRe.lastIndex = 0;
        current = current.replace(
          claimRe,
          (
            fullMatch,
            pre: string | undefined,
            lvl1: string | undefined,
            lvl2: string | undefined,
            post: string | undefined,
          ) => {
            const claimed = (lvl1 || lvl2 || "").toUpperCase();
            if (!claimed || !CEFR_RANK[claimed] || CEFR_RANK[claimed] <= maxRank) return fullMatch;
            const q =
              language === "fr"
                ? `Votre niveau de langue documenté est ${maxDocLevel} (et non ${claimed}) : confirmez-vous votre niveau actuel ?`
                : `Your documented language level is ${maxDocLevel} (not ${claimed}): can you confirm your current level?`;
            if (!questions.includes(q)) questions.push(q);
            return pre ? `${pre}${maxDocLevel}` : `${maxDocLevel}${post ?? ""}`;
          },
        );
      } else {
        // No CEFR level documented in profile: check if the language itself is positively mentioned.
        const langMentionRe = new RegExp(`\\b(?:${lang.re})\\b`, "i");
        const langInProfile =
          langMentionRe.test(profileText) &&
          !isTermNegatedInProfile(lang.labelEn, profileText) &&
          !isTermNegatedInProfile(lang.labelFr, profileText);

        claimRe.lastIndex = 0;
        const firstMatch = claimRe.exec(current);
        const claimed = ((firstMatch?.[2] || firstMatch?.[3]) ?? "").toUpperCase();

        if (!langInProfile) {
          dropSentence = true;
          const q =
            language === "fr"
              ? `Pouvez-vous confirmer votre niveau en ${lang.labelFr}${claimed ? ` (${claimed})` : ""} ? Cette mention a été retirée car la langue ne figure pas dans votre profil.`
              : `Can you confirm your ${lang.labelEn} level${claimed ? ` (${claimed})` : ""}? This claim was removed because ${lang.labelEn} is not documented in your profile.`;
          if (!questions.includes(q)) questions.push(q);
          break;
        }

        // Language is mentioned in profile without a CEFR grade: strip the unverified CEFR grade
        current = current
          .replace(new RegExp(`\\b(A1|A2|B1|B2|C1|C2)\\b`, "gi"), "")
          .replace(/\s{2,}/g, " ")
          .replace(/\s+([,.;!?])/g, "$1")
          .trim();
        const q =
          language === "fr"
            ? `Pouvez-vous confirmer votre niveau CECRL en ${lang.labelFr}${claimed ? ` (${claimed})` : ""} ? Le niveau non documenté a été retiré.`
            : `Can you confirm your CEFR level in ${lang.labelEn}${claimed ? ` (${claimed})` : ""}? The undocumented level was removed.`;
        if (!questions.includes(q)) questions.push(q);
      }
    }

    if (!dropSentence && current.trim()) {
      keptSentences.push(current.trim());
    }
  }

  return { text: joinCleanedSentences(keptSentences), questions };
}

/**
 * Guards against cross-company achievement leakage in `tailoredCv.experiences[]`:
 * if an entry for Company B mentions another employer's name or a distinctive numeric
 * figure (>= 3 digits or percentage) documented ONLY in Company A's source experience,
 * removes the leaked foreign-company sentence/clause and raises a verification question.
 */
export function guardCrossCompanyExperienceLeakage(
  cvExperiences: Array<{ id: string; role?: string; description: string }>,
  sourceExperiences: Array<{ id: string; role?: string; company?: string; description: string }>,
  language: "fr" | "en",
): {
  experiences: Array<{ id: string; role?: string; description: string }>;
  questions: string[];
} {
  if (cvExperiences.length < 2 || sourceExperiences.length < 2) {
    return { experiences: cvExperiences, questions: [] };
  }
  const sourceById = new Map(sourceExperiences.map((e) => [e.id, e]));
  const questions: string[] = [];

  const tokensByExpId = new Map<string, Set<string>>();
  for (const src of sourceExperiences) {
    const nums = new Set<string>();
    const re = /\b\d{3,}(?:[.,]\d+)?\b|\b\d{1,3}(?:[.,]\d+)?%/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src.description)) !== null) {
      nums.add(m[0]);
    }
    tokensByExpId.set(src.id, nums);
  }

  const cleaned = cvExperiences.map((item) => {
    const ownSrc = sourceById.get(item.id);
    if (!ownSrc) return item;
    const ownTokens = tokensByExpId.get(item.id) ?? new Set<string>();
    const ownCompanyNorm = normalizeForMatch(ownSrc.company ?? "");
    const ownDescNorm = normalizeForMatch(ownSrc.description);

    const otherSources = sourceExperiences.filter((s) => s.id !== item.id);
    const sentences = item.description.split(/(?<=[.!?\n])\s+/).filter(Boolean);
    const keptSentences: string[] = [];

    for (const sentence of sentences) {
      let leakedFrom: string | null = null;
      const sentNorm = normalizeForMatch(sentence);

      for (const other of otherSources) {
        const otherCompany = (other.company ?? "").trim();
        const otherCompanyNorm = normalizeForMatch(otherCompany);
        if (
          otherCompanyNorm.length >= 3 &&
          otherCompanyNorm !== ownCompanyNorm &&
          !ownDescNorm.includes(otherCompanyNorm) &&
          new RegExp(`(?<![a-z0-9])${escapeRegex(otherCompanyNorm)}(?![a-z0-9])`, "i").test(sentNorm)
        ) {
          leakedFrom = otherCompany;
          break;
        }
        const otherTokens = tokensByExpId.get(other.id) ?? new Set<string>();
        for (const tok of otherTokens) {
          if (ownTokens.has(tok) || ownSrc.description.includes(tok)) continue;
          if (sentence.includes(tok)) {
            leakedFrom = otherCompany || other.role || "autre expérience";
            break;
          }
        }
        if (leakedFrom) break;
      }

      if (leakedFrom) {
        const q =
          language === "fr"
            ? `Un résultat attribué à « ${leakedFrom} » a été retiré du poste « ${ownSrc.company || ownSrc.role || item.id} » afin d’éviter toute confusion entre expériences.`
            : `An achievement documented under "${leakedFrom}" was removed from "${ownSrc.company || ownSrc.role || item.id}" to prevent cross-company attribution.`;
        if (!questions.includes(q)) questions.push(q);
      } else {
        keptSentences.push(sentence);
      }
    }

    return {
      ...item,
      description: keptSentences.length > 0 ? keptSentences.join(" ") : ownSrc.description,
    };
  });

  return { experiences: cleaned, questions };
}
