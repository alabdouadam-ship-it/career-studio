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

const COMPARATOR_PHRASE_RE =
  /\b(plus de|au moins|moins de|près de|environ|more than|over|at least|under)\s+(\d[\d\s\u00a0.,]*\d|\d+)/gi;

const PRECEDING_COMPARATOR_RE =
  /(?:plus de|au moins|moins de|près de|environ|more than|over|at least|under|[><≥≤])\s*$/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Preserves exact numeric comparators (such as "plus de 70 000" or "more than 70,000")
 * from experience descriptions when a generated CV summary drops the comparator and
 * cites the bare number ("70 000") instead.
 */
export function preserveSummaryComparators(
  summary: string,
  experiences: Array<{ description: string }>,
): string {
  if (!summary.trim() || !experiences.length) return summary;
  const corpus = experiences.map((e) => e.description).join("\n");
  const seen = new Map<string, string>();
  let match: RegExpExecArray | null;
  COMPARATOR_PHRASE_RE.lastIndex = 0;
  while ((match = COMPARATOR_PHRASE_RE.exec(corpus)) !== null) {
    const comparator = match[1].trim();
    const num = match[2].trim();
    const normalizedNum = num.replace(/[\s\u00a0]/g, "");
    if (normalizedNum.length >= 3 && !seen.has(normalizedNum)) {
      seen.set(normalizedNum, comparator);
    }
  }
  if (!seen.size) return summary;

  let updated = summary;
  for (const [normalizedNum, comparator] of seen) {
    const flexibleNumPattern = normalizedNum
      .split("")
      .map((ch) => escapeRegex(ch))
      .join("[\\s\\u00a0.,]?");
    const re = new RegExp(`(?<!\\d)(${flexibleNumPattern})(?!\\d)`, "g");
    updated = updated.replace(re, (found, _group, offset, fullStr) => {
      const before = String(fullStr).slice(Math.max(0, Number(offset) - 24), Number(offset));
      if (PRECEDING_COMPARATOR_RE.test(before)) return found;
      return `${comparator} ${found}`;
    });
  }
  return updated;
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
