export const MAX_DEFAULT_AI_CONTEXT_CHARS = 60_000;
export const MAX_NAME_APPLICATION_CONTEXT_CHARS = 4_000;
export const MAX_CONTEXTUALIZE_CONTEXT_CHARS = 12_000;

export const SUPPORT_CHAT_BURST_WINDOW_MS = 10 * 60 * 1000;
export const SUPPORT_CHAT_BURST_LIMIT = 15;
export const SUPPORT_CHAT_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const SUPPORT_CHAT_DAILY_LIMIT = 30;

export const NAME_APPLICATION_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const NAME_APPLICATION_DAILY_LIMIT = 50;

export const CONTEXTUALIZE_MONTHLY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
export const CONTEXTUALIZE_MONTHLY_LIMIT = 200;

export function maxContextCharsForTask(task?: string): number {
  if (task === "name_application") return MAX_NAME_APPLICATION_CONTEXT_CHARS;
  if (task === "contextualize_transcript") return MAX_CONTEXTUALIZE_CONTEXT_CHARS;
  return MAX_DEFAULT_AI_CONTEXT_CHARS;
}

export function contextTooLargeMessage(task: string | undefined, locale?: string): string {
  const en = locale === "en";
  if (task === "name_application") {
    return en
      ? "The text used to name the application exceeds 4,000 characters. Shorten the supplied text before trying again."
      : "Le texte envoyé pour nommer la candidature dépasse 4 000 caractères. Raccourcissez le texte avant de réessayer.";
  }
  if (task === "contextualize_transcript") {
    return en
      ? "The text to clean up exceeds 12,000 characters. Shorten the transcript before trying again."
      : "Le texte à corriger dépasse 12 000 caractères. Raccourcissez la transcription avant de réessayer.";
  }
  return en
    ? "The profile and offer exceed 60,000 characters. Shorten the supplied text before trying again."
    : "Le profil et l’offre dépassent 60 000 caractères. Raccourcissez le texte fourni avant de réessayer.";
}

export function nameApplicationLimitMessage(locale?: string): string {
  return locale === "en"
    ? "You have reached today’s limit for automatic application naming (50/day). You can type a name manually or try again tomorrow."
    : "Vous avez atteint la limite quotidienne de nommage automatique (50/jour). Vous pouvez saisir un nom manuellement ou réessayer demain.";
}

export function contextualizeMonthlyLimitMessage(locale?: string): string {
  return locale === "en"
    ? "You have reached the monthly fair-use limit (200 text cleanups/month) for this free tool. You can edit your text directly or try again next month."
    : "Vous avez atteint la limite mensuelle d’usage équitable (200 corrections de texte/mois) pour cet outil gratuit. Vous pouvez modifier votre texte directement ou réessayer le mois prochain.";
}

export function supportRateLimitMessage(locale: "fr" | "en", reason: "burst" | "daily"): string {
  if (reason === "daily") {
    return locale === "fr"
      ? "Vous avez atteint la limite quotidienne de l’assistant IA (30 messages/jour). Vous pouvez consulter les catégories de la FAQ ci-contre ou relire vos réponses précédentes, et revenir demain pour l’assistant IA."
      : "You have reached the daily AI assistant limit (30 messages/day). You can browse the FAQ categories right next to this window or review previous answers, and come back tomorrow for AI chat.";
  }
  return locale === "fr"
    ? "Vous avez atteint la limite temporaire de l’assistant IA. Vous pouvez consulter les catégories de la FAQ ci-contre pour trouver votre réponse."
    : "You reached the temporary AI assistant limit. You can browse the FAQ categories right next to this window to find your answer.";
}

/**
 * Serializes `{ jobTitle, company, jobOffer }` for `name_application` while
 * guaranteeing the resulting JSON string is strictly <= 4,000 characters,
 * even when quotes, newlines, or unicode escape sequences expand length.
 */
export function buildBoundedNameApplicationContext(input: {
  jobTitle: string;
  company: string;
  jobOffer: string;
}): string {
  let jobTitle = String(input.jobTitle ?? "").slice(0, 300);
  let company = String(input.company ?? "").slice(0, 300);
  let jobOffer = String(input.jobOffer ?? "").slice(0, 3500);

  let serialized = JSON.stringify({ jobTitle, company, jobOffer });
  while (serialized.length > MAX_NAME_APPLICATION_CONTEXT_CHARS && jobOffer.length > 0) {
    const excess = serialized.length - MAX_NAME_APPLICATION_CONTEXT_CHARS;
    const cut = Math.max(1, Math.ceil(excess * 0.75));
    jobOffer = jobOffer.slice(0, Math.max(0, jobOffer.length - cut));
    serialized = JSON.stringify({ jobTitle, company, jobOffer });
  }
  while (serialized.length > MAX_NAME_APPLICATION_CONTEXT_CHARS && company.length > 0) {
    company = company.slice(0, Math.max(0, company.length - 16));
    serialized = JSON.stringify({ jobTitle, company, jobOffer });
  }
  while (serialized.length > MAX_NAME_APPLICATION_CONTEXT_CHARS && jobTitle.length > 0) {
    jobTitle = jobTitle.slice(0, Math.max(0, jobTitle.length - 16));
    serialized = JSON.stringify({ jobTitle, company, jobOffer });
  }
  return serialized;
}

export function evaluateQuota(args: {
  inMemoryCount: number;
  dbCount?: number | null;
  limit: number;
}): { allowed: boolean; used: number } {
  const mem = Number.isFinite(args.inMemoryCount) ? Math.max(0, args.inMemoryCount) : 0;
  const db = typeof args.dbCount === "number" && Number.isFinite(args.dbCount) ? Math.max(0, args.dbCount) : 0;
  const used = Math.max(mem, db);
  return { allowed: used < args.limit, used };
}

export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly nowFn: () => number;
  private readonly maxKeys: number;

  constructor(nowFn: () => number = Date.now, maxKeys = 2000) {
    this.nowFn = nowFn;
    this.maxKeys = maxKeys;
  }

  count(key: string, windowMs: number): number {
    const cutoff = this.nowFn() - windowMs;
    const recent = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length > 0) {
      this.buckets.set(key, recent);
    } else {
      this.buckets.delete(key);
    }
    return recent.length;
  }

  check(key: string, limit: number, windowMs: number): boolean {
    return this.count(key, windowMs) < limit;
  }

  record(key: string, windowMs: number): number {
    const now = this.nowFn();
    const cutoff = now - windowMs;
    const recent = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    recent.push(now);
    this.buckets.set(key, recent);
    if (this.buckets.size > this.maxKeys) {
      for (const [k, list] of this.buckets) {
        if (!list.some((ts) => ts > cutoff)) this.buckets.delete(k);
      }
    }
    return recent.length;
  }

  clear(): void {
    this.buckets.clear();
  }
}
