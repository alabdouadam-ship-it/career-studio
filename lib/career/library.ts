import { applicationLabel, hasJobTarget, type ApplicationSummary } from "./applications.ts";
import type { HistorySummary } from "./history.ts";

export function documentLabel(app: ApplicationSummary, fallback: string) {
  return applicationLabel(app) || fallback;
}

function formatDocumentTimestamp(iso: string | undefined, locale: "fr" | "en"): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleString(locale === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Computes stable, disambiguated titles for every dossier in `Mes documents`.
 * When two dossiers share the same base title, appends timestamp (date + time)
 * and, if still colliding within the same minute, a short stable ID suffix.
 */
export function resolveUniqueDocumentTitles(
  docs: ReadonlyArray<ApplicationSummary>,
  locale: "fr" | "en",
  fallback: string,
): Map<string, string> {
  const baseById = new Map<string, string>();
  const baseCounts = new Map<string, number>();

  for (const app of docs) {
    let base: string;
    if (app.name?.trim() || app.jobTitle?.trim() || app.company?.trim()) {
      base = documentLabel(app, fallback);
    } else {
      const ts = formatDocumentTimestamp(app.updatedAt, locale);
      base = ts ? (locale === "fr" ? `CV général · ${ts}` : `General CV · ${ts}`) : fallback;
    }
    baseById.set(app.id, base);
    baseCounts.set(base, (baseCounts.get(base) ?? 0) + 1);
  }

  const withTimeById = new Map<string, string>();
  const withTimeCounts = new Map<string, number>();
  for (const app of docs) {
    const base = baseById.get(app.id) ?? fallback;
    let candidate = base;
    if ((baseCounts.get(base) ?? 0) > 1) {
      const ts = formatDocumentTimestamp(app.updatedAt, locale);
      if (ts && !base.includes(ts)) {
        candidate = `${base} · ${ts}`;
      }
    }
    withTimeById.set(app.id, candidate);
    withTimeCounts.set(candidate, (withTimeCounts.get(candidate) ?? 0) + 1);
  }

  const finalMap = new Map<string, string>();
  for (const app of docs) {
    const candidate = withTimeById.get(app.id) ?? fallback;
    if ((withTimeCounts.get(candidate) ?? 0) > 1) {
      finalMap.set(app.id, `${candidate} · #${app.id.slice(0, 6)}`);
    } else {
      finalMap.set(app.id, candidate);
    }
  }
  return finalMap;
}
export function documentMatches(app: ApplicationSummary, query: string, fallback: string) {
  const terms = [documentLabel(app, fallback), app.hasCv ? "CV" : "", app.hasLetter ? "letter lettre" : ""].join(" ");
  return terms.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}
export function evaluatedOffers(entries: HistorySummary[], applications: ApplicationSummary[]) {
  const current = new Map(applications.filter(hasJobTarget).map(a => [a.id, a]));
  const seen = new Set<string>();
  return [...entries].sort((a,b) => b.createdAt.localeCompare(a.createdAt)).flatMap(entry => {
    const app = current.get(entry.applicationId);
    if (entry.kind !== "match_report" || !app || seen.has(entry.applicationId)) return [];
    seen.add(entry.applicationId);
    return [{ ...entry, title: applicationLabel(app) || [entry.jobTitle, entry.company].filter(Boolean).join(" — ") }];
  });
}
