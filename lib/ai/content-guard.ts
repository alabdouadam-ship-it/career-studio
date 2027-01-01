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
  /\b(across\s+(?:these|all|my)\s+(?:projects|roles|positions)|consistently\s+(?:used|applied|worked\s+with)|dans\s+tous\s+mes\s+projets|syst[ée]matiquement\s+utilis[ée])\b/i;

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
    .replace(/\bDuring my mission with\b/gi, "While working with")
    .replace(/\bI supervised data quality criteria\b/gi, "I worked with teams to define data quality criteria");
}
