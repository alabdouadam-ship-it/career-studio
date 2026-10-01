import { applicationLabel, hasJobTarget, type ApplicationSummary } from "./applications.ts";
import type { HistorySummary } from "./history.ts";

export function documentLabel(app: ApplicationSummary, fallback: string) {
  return applicationLabel(app) || fallback;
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
