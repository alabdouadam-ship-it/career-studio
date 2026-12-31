import type { Locale } from "../i18n.ts";

const FR_MONTHS = [
  "Janv.",
  "Févr.",
  "Mars",
  "Avr.",
  "Mai",
  "Juin",
  "Juil.",
  "Août",
  "Sept.",
  "Oct.",
  "Nov.",
  "Déc.",
] as const;

const EN_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const FR_TO_EN_MONTHS: Array<[RegExp, string]> = [
  [/\bjanvier\b|\bjanv\.?|\bjan\./gi, "Jan"],
  [/\bf[ée]vrier\b|\bf[ée]vr\.?|\bf[ée]v\./gi, "Feb"],
  [/\bmars\b/gi, "Mar"],
  [/\bavril\b|\bavr\.?/gi, "Apr"],
  [/\bmai\.?/gi, "May"],
  [/\bjuin\b/gi, "Jun"],
  [/\bjuillet\b|\bjuil\.?/gi, "Jul"],
  [/\bao[ûu]t\b/gi, "Aug"],
  [/\bseptembre\b|\bsept\.?/gi, "Sep"],
  [/\boctobre\b|\boct\./gi, "Oct"],
  [/\bnovembre\b|\bnov\./gi, "Nov"],
  [/\bd[ée]cembre\b|\bd[ée]c\.?/gi, "Dec"],
];

const EN_TO_FR_MONTHS: Array<[RegExp, string]> = [
  [/\bjanuary\b|\bjan\.?\b/gi, "Janv."],
  [/\bfebruary\b|\bfeb\.?\b/gi, "Févr."],
  [/\bmarch\b|\bmar\.?\b/gi, "Mars"],
  [/\bapril\b|\bapr\.?\b/gi, "Avr."],
  [/\bmay\b/gi, "Mai"],
  [/\bjune\b|\bjun\.?\b/gi, "Juin"],
  [/\bjuly\b|\bjul\.?\b/gi, "Juil."],
  [/\baugust\b|\baug\.?\b/gi, "Août"],
  [/\bseptember\b|\bsep\.?\b|\bsept\.?\b/gi, "Sept."],
  [/\boctober\b|\boct\.?\b/gi, "Oct."],
  [/\bnovember\b|\bnov\.?\b/gi, "Nov."],
  [/\bdecember\b|\bdec\.?\b/gi, "Déc."],
];

const FR_FULL_TO_SHORT: Array<[RegExp, string]> = [
  [/\bjanvier\b|\bjanv\.?/gi, "Janv."],
  [/\bf[ée]vrier\b|\bf[ée]vr\.?|\bf[ée]v\./gi, "Févr."],
  [/\bmars\b/gi, "Mars"],
  [/\bavril\b|\bavr\.?/gi, "Avr."],
  [/\bmai\b/gi, "Mai"],
  [/\bjuin\b/gi, "Juin"],
  [/\bjuillet\b|\bjuil\.?/gi, "Juil."],
  [/\bao[ûu]t\b/gi, "Août"],
  [/\bseptembre\b|\bsept\.?/gi, "Sept."],
  [/\boctobre\b|\boct\.?/gi, "Oct."],
  [/\bnovembre\b|\bnov\.?/gi, "Nov."],
  [/\bd[ée]cembre\b|\bd[ée]c\.?/gi, "Déc."],
];

function formatMonthYear(monthIndex: number, year: string, locale: Locale): string {
  const months = locale === "en" ? EN_MONTHS : FR_MONTHS;
  return `${months[monthIndex]} ${year}`;
}

/**
 * Normalizes numeric (YYYY-MM, MM/YYYY, YYYY-MM-DD, DD/MM/YYYY) and textual
 * CV dates into a consistent localized month-year format without altering
 * year-only values or guessing unparseable free text.
 */
export function normalizeCvDate(value: string, locale: Locale): string {
  const trimmed = value.trim();
  if (!trimmed) return "";

  // ISO YYYY-MM or YYYY-MM-DD or YYYY/MM
  const isoMatch = /^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/.exec(trimmed);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = Number(isoMatch[2]);
    if (month >= 1 && month <= 12) return formatMonthYear(month - 1, year, locale);
  }

  // MM/YYYY or MM-YYYY
  const myMatch = /^(\d{1,2})[-/](\d{4})$/.exec(trimmed);
  if (myMatch) {
    const month = Number(myMatch[1]);
    const year = myMatch[2];
    if (month >= 1 && month <= 12) return formatMonthYear(month - 1, year, locale);
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const month = Number(dmyMatch[2]);
    const year = dmyMatch[3];
    if (month >= 1 && month <= 12) return formatMonthYear(month - 1, year, locale);
  }

  let out = trimmed;
  const rules = locale === "en" ? FR_TO_EN_MONTHS : [...EN_TO_FR_MONTHS, ...FR_FULL_TO_SHORT];
  for (const [pattern, replacement] of rules) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(/([A-Za-zÀ-ÿ])\.(\d{4})/g, "$1. $2").replace(/\s{2,}/g, " ").trim();
  return out;
}
