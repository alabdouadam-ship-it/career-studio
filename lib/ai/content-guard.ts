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
  "tests unitaires",
  "unit tests",
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Audits a generated letter for daily-frequency claims attached to a specific tool/duty
 * (e.g. "manipuler quotidiennement des requêtes SQL") when no single source experience
 * pairs that tool/duty with daily frequency.
 */
export function findUnsupportedFrequencyClaims(
  letterText: string,
  experiences: Array<{ role?: string; company?: string; description: string }>,
): Array<{ tool: string; frequency: string; sentence: string }> {
  const findings: Array<{ tool: string; frequency: string; sentence: string }> = [];
  const sentences = letterText.split(/(?<=[.!?\n])\s+/);

  for (const sentence of sentences) {
    const freqMatch = sentence.match(DAILY_FREQ_RE);
    if (!freqMatch) continue;
    for (const tool of AUDIT_TOOLS) {
      const toolRe = new RegExp(`(?<![a-z0-9])${escapeRegex(tool)}(?![a-z0-9])`, "i");
      if (!toolRe.test(sentence)) continue;
      const supportedInSameRole = experiences.some(
        (exp) => toolRe.test(exp.description) && DAILY_FREQ_RE.test(exp.description),
      );
      if (!supportedInSameRole) {
        findings.push({ tool, frequency: freqMatch[1], sentence: sentence.trim() });
      }
    }
  }
  return findings;
}
