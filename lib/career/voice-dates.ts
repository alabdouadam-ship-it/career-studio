import type { VoiceExperience } from "../ai/schemas.ts";

const YEAR_RE = /\b(19\d{2}|20\d{2})\b/g;

// Explicit instructions refusing start/end dates or stating both boundaries are unknown.
const REFUSE_BOTH_DATES_RE =
  /(?:لا\s*تحط\s*تاريخ\s*بداية\s*ولا\s*نهاية|لا\s*تضع\s*تاريخ\s*بداية\s*ولا\s*نهاية|بدون\s*تاريخ\s*بداية\s*أو\s*نهاية|ما\s*بعرف\s*إن\s*كنت\s*بدأت\s*قبلها\s*أو\s*خلصت\s*بعدها|لا\s*أعرف\s*متى\s*بدأت\s*أو\s*انتهيت|do\s+not\s+(?:put|add|set)\s+(?:a\s+)?start\s+(?:or|and)\s+end\s+date|don't\s+know\s+(?:if|when)\s+i\s+started\s+or\s+(?:ended|finished)|ne\s+mets?\s+pas\s+de\s+date\s+de\s+d[ée]but\s+ni\s+de\s+fin|ne\s+sais\s+pas\s+si\s+j'ai\s+commenc[ée]\s+avant\s+ou\s+(?:fini|termin[ée])\s+apr[èe]s)/i;

// Explicit start boundary cues (Arabic, French, English)
const START_CUE_RE =
  /(?:بدأت|بديت|ابتدأت|منذ|من\s+(?:عام|سنة)\s*\d{4}|\bstarted\b|\bbegan\b|\bsince\b|\bfrom\s+(?:19|20)\d{2}\b|\bcommenc[ée](?![a-z])|\bd[ée]but[ée](?![a-z])|\bdepuis\b)/i;

// Explicit end boundary cues (Arabic, French, English)
const END_CUE_RE =
  /(?:انتهيت|خلصت|أنهيت|غادرت|توقفت|حتى\s+(?:عام|سنة)\s*\d{4}|\bended\b|\bfinished\b|\bleft\b|\buntil\b|\btermin[ée](?![a-z])|\bfini\b|\bquitt[ée](?![a-z])|\bjusqu['’])/i;

// Explicit both-in-same-year cues (e.g., "started and ended in 2020", "بدأت وانتهيت عام 2020")
const BOTH_SAME_YEAR_RE =
  /(?:(?:بدأت|بديت)\s+و(?:انتهيت|خلصت)|(?:started|began)\s+and\s+(?:ended|finished)|(?:commenc[ée]|d[ée]but[ée])\s+et\s+(?:termin[ée]|fini))/i;

// Explicit ongoing role cues (Arabic, French, English)
const ONGOING_CUE_RE =
  /(?:حالي[اًا]|ما\s*زلت|لحد\s*الآن|حتى\s*الآن|مستمر|قيد\s*العمل|\bcurrently\b|\bstill\s+(?:work|working|there|in)\b|\bongoing\b|\bto\s+present\b|\bactuellement\b|\ben\s+cours\b|\btoujours\s+en\s+poste\b|\bjusqu['’]à\s+aujourd['’]hui\b)/i;

// Month uncertainty cues (Arabic, French, English)
const MONTH_UNCERTAIN_RE =
  /(?:مش\s*متذكر\s*الشهر|ما\s*بتذكر\s*الشهر|لا\s*أذكر\s*الشهر|غير\s*متأكد\s*من\s*الشهر|maybe\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|not\s+sure\s+(?:about\s+)?the\s+month|peut-être\s+(?:janv|f[ée]vr|mars|avr|mai|juin|juil|ao[ûu]t|sept|oct|nov|d[ée]c)|ne\s+me\s+souviens\s+pas\s+du\s+mois)/i;

// Approximate year cues without explicit start/end boundaries
const APPROX_YEAR_RE =
  /(?:(?:حوالي|تقريب[اًا]|نحو|قرابة)\s*(19\d{2}|20\d{2})|\b(?:around|about|roughly|circa)\s+(19\d{2}|20\d{2})\b|\b(?:vers|environ|autour\s+de)\s+(19\d{2}|20\d{2})\b)/i;

// Bare working-year phrases without start/end boundaries
const BARE_YEAR_PERIOD_RE =
  /(?:(?:عملت|اشتغلت|كنت\s+موظف|كنت\s+أعمل)[^\n.؟?!]{0,60}(?:خلال|في\s+سنة|في\s+عام|سنة|عام)\s*(19\d{2}|20\d{2})|(?:worked|employed)[^\n.?!]{0,40}\b(?:in|during)\s+(19\d{2}|20\d{2})\b|(?:travaill[ée]|employ[ée])[^\n.?!]{0,40}\b(?:en|pendant|durant)\s+(19\d{2}|20\d{2})\b)/i;

function extractYears(text: string): string[] {
  const matches = text.match(YEAR_RE) ?? [];
  return Array.from(new Set(matches));
}

function stripMonthKeepYear(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const year = trimmed.match(/\b(19\d{2}|20\d{2})\b/)?.[1];
  return year ?? trimmed;
}

function appendContextNote(notes: string, year: string, locale: "fr" | "en"): string {
  if (!year) return notes;
  if (notes.includes(year)) return notes;
  const label = locale === "fr" ? `Année mentionnée (contexte) : ${year}` : `Mentioned year (context): ${year}`;
  return [notes.trim(), label].filter(Boolean).join("\n");
}

function ensureDateConfirmation(confirmations: string[] | undefined, locale: "fr" | "en"): string[] {
  const list = [...(confirmations ?? [])];
  const alreadyAsksDate = list.some((q) => /(?:date|début|fin|start|end|تاريخ|بداية|نهاية)/i.test(q));
  if (!alreadyAsksDate && list.length < 10) {
    list.push(
      locale === "fr"
        ? "Quelles sont les dates exactes de début et de fin de cette expérience ?"
        : "What are the exact start and end dates for this experience?",
    );
  }
  return list;
}

/**
 * Deterministic post-normalization guard for AI-proposed voice/text experience drafts.
 * Enforces:
 * - A known working year alone ("worked during 2020") never becomes startDate or endDate.
 * - Explicit start-only keeps startDate and clears endDate.
 * - Explicit end-only keeps endDate and clears startDate.
 * - Explicit "started and ended in YYYY" keeps both.
 * - Empty endDate never implies current = true unless ongoing is explicitly stated.
 * - Uncertain month never keeps an invented month.
 * Never mutates already-saved database records.
 */
export function normalizeVoiceExperienceDates(
  draft: VoiceExperience,
  transcript: string,
  locale: "fr" | "en" = "fr",
): VoiceExperience {
  const text = transcript.trim();
  if (!text) return draft;

  let startDate = draft.startDate.trim();
  let endDate = draft.endDate.trim();
  let current = Boolean(draft.current);
  let notes = draft.notes.trim();
  let confirmations = draft.confirmations ? [...draft.confirmations] : undefined;

  const years = extractYears(text);
  const hasOngoing = ONGOING_CUE_RE.test(text);
  const refusesBoth = REFUSE_BOTH_DATES_RE.test(text);
  const hasBothSameYear = BOTH_SAME_YEAR_RE.test(text);
  const hasStartCue = !refusesBoth && START_CUE_RE.test(text);
  const hasEndCue = !refusesBoth && END_CUE_RE.test(text);
  const isBareYearPeriod =
    !refusesBoth && !hasStartCue && !hasEndCue && (BARE_YEAR_PERIOD_RE.test(text) || APPROX_YEAR_RE.test(text));

  // Rule 1: Never invent a month when the speaker explicitly expressed month uncertainty.
  if (MONTH_UNCERTAIN_RE.test(text)) {
    startDate = stripMonthKeepYear(startDate);
    endDate = stripMonthKeepYear(endDate);
  }

  // Rule 2: Explicit refusal/uncertainty of both boundaries OR bare working-year phrase.
  if (refusesBoth || isBareYearPeriod) {
    const contextYear =
      years[0] ||
      startDate.match(/\b(19\d{2}|20\d{2})\b/)?.[1] ||
      endDate.match(/\b(19\d{2}|20\d{2})\b/)?.[1] ||
      "";
    startDate = "";
    endDate = "";
    current = false;
    if (contextYear) {
      notes = appendContextNote(notes, contextYear, locale);
    }
    confirmations = ensureDateConfirmation(confirmations, locale);
  } else if (hasBothSameYear) {
    // Rule 3: Explicit "started and ended in YYYY" keeps both boundaries; not ongoing.
    if (years.length === 1) {
      if (!startDate) startDate = years[0];
      if (!endDate) endDate = years[0];
    }
    current = false;
  } else if (hasStartCue && !hasEndCue) {
    // Rule 4: Start-only — never fabricate an endDate, and only ongoing if explicitly stated.
    if (!startDate && years.length === 1) startDate = years[0];
    endDate = "";
    current = hasOngoing;
  } else if (hasEndCue && !hasStartCue) {
    // Rule 5: End-only — never fabricate a startDate; not ongoing.
    if (!endDate && years.length === 1) endDate = years[0];
    startDate = "";
    current = false;
  } else if (current && !hasOngoing) {
    // Rule 6: Empty endDate never implies current = true without an explicit ongoing cue.
    current = false;
  }

  if (current) {
    endDate = "";
  }

  return {
    ...draft,
    startDate,
    endDate,
    current,
    notes,
    ...(confirmations ? { confirmations } : {}),
  };
}
