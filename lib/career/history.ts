import { z } from "zod";
import { jobMatchSchema, tailoredCvSchema, type JobMatch, type TailoredCv } from "../ai/schemas.ts";

// One line of the history: a match analysis, a tailored CV, or a letter,
// with the date and the job it was made for.
export const HISTORY_KINDS = ["match_report", "tailored_cv", "letter"] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];

export type HistorySummary = {
  id: string;
  applicationId: string;
  kind: HistoryKind;
  method: "ai" | "template";
  jobTitle: string;
  company: string;
  score: number | null;
  verdict: JobMatch["verdict"] | null;
  createdAt: string;
};

export type HistoryEntry = HistorySummary & {
  jobOffer: string;
  matchReport: JobMatch | null;
  tailoredCv: TailoredCv | null;
  letterText: string;
  letterConfirmations?: string[];
};

export const HISTORY_SUMMARY_COLUMNS = "id, application_id, kind, method, job_title, company, score, verdict, created_at";
export const HISTORY_COLUMNS = HISTORY_SUMMARY_COLUMNS + ", job_offer, content, letter_text";

const str = z.preprocess((value) => (typeof value === "string" ? value : ""), z.string());
const summaryRow = z.object({
  id: z.string(),
  application_id: z.string(),
  kind: z.enum(HISTORY_KINDS),
  method: z.preprocess((value) => (value === "template" ? "template" : "ai"), z.enum(["ai", "template"])),
  job_title: str,
  company: str,
  score: z.preprocess((value) => (typeof value === "number" ? value : null), z.number().nullable()),
  verdict: z.preprocess(
    (value) => (["apply", "prepare_then_apply", "not_recommended"].includes(value as string) ? value : null),
    z.enum(["apply", "prepare_then_apply", "not_recommended"]).nullable(),
  ),
  created_at: str,
});

export function historySummaryFromRow(row: unknown): HistorySummary | null {
  const parsed = summaryRow.safeParse(row);
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    id: r.id, applicationId: r.application_id, kind: r.kind, method: r.method,
    jobTitle: r.job_title, company: r.company, score: r.score, verdict: r.verdict, createdAt: r.created_at,
  };
}

export function historyEntryFromRow(row: unknown): HistoryEntry | null {
  const summary = historySummaryFromRow(row);
  if (!summary || !row || typeof row !== "object") return null;
  const raw = row as Record<string, unknown>;
  // Stored AI results are re-validated; anything unusable is not shown.
  const report = summary.kind === "match_report" ? jobMatchSchema.safeParse(raw.content) : null;
  const cv = summary.kind === "tailored_cv" ? tailoredCvSchema.safeParse(raw.content) : null;
  const letterMeta =
    summary.kind === "letter" && raw.content && typeof raw.content === "object" && "confirmations" in (raw.content as Record<string, unknown>)
      ? (raw.content as { confirmations?: unknown }).confirmations
      : undefined;
  const letterConfirmations = Array.isArray(letterMeta)
    ? letterMeta.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 10)
    : [];
  return {
    ...summary,
    jobOffer: typeof raw.job_offer === "string" ? raw.job_offer : "",
    matchReport: report?.success ? report.data : null,
    tailoredCv: cv?.success ? cv.data : null,
    letterText: typeof raw.letter_text === "string" ? raw.letter_text : "",
    ...(summary.kind === "letter" ? { letterConfirmations } : {}),
  };
}

// Input of the record action; limits mirror the database constraints.
export const historyInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("match_report"), report: jobMatchSchema }),
  z.object({ kind: z.literal("tailored_cv"), cv: tailoredCvSchema }),
  z.object({
    kind: z.literal("letter"),
    method: z.enum(["ai", "template"]),
    text: z.string().min(1).max(30000),
    confirmations: z.array(z.string().trim().min(1).max(500)).max(10).optional(),
  }),
]).and(z.object({ id: z.string().uuid() }));
export type HistoryInput = z.infer<typeof historyInputSchema>;

export function historyToRow(
  entry: HistoryInput,
  app: { id: string; jobTitle: string; company: string; jobOffer: string },
) {
  return {
    id: entry.id,
    application_id: app.id,
    kind: entry.kind,
    method: entry.kind === "letter" ? entry.method : "ai",
    job_title: app.jobTitle,
    company: app.company,
    job_offer: app.jobOffer,
    score: entry.kind === "match_report" ? entry.report.score : null,
    verdict: entry.kind === "match_report" ? entry.report.verdict : null,
    content:
      entry.kind === "match_report"
        ? entry.report
        : entry.kind === "tailored_cv"
          ? entry.cv
          : entry.confirmations?.length
            ? { confirmations: entry.confirmations }
            : null,
    letter_text: entry.kind === "letter" ? entry.text : "",
  };
}

/** The summary shown in the list right after an entry is recorded. */
export function historySummaryOf(entry: HistoryInput, app: { id: string; jobTitle: string; company: string }, createdAt: string): HistorySummary {
  return {
    id: entry.id, applicationId: app.id, kind: entry.kind,
    method: entry.kind === "letter" ? entry.method : "ai",
    jobTitle: app.jobTitle, company: app.company,
    score: entry.kind === "match_report" ? entry.report.score : null,
    verdict: entry.kind === "match_report" ? entry.report.verdict : null,
    createdAt,
  };
}
