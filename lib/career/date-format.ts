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
  [/\bjanvier\b|\bjanv\.?(?![A-Za-zÀ-ÿ])|\bjan\.(?![A-Za-zÀ-ÿ])/gi, "Jan"],
  [/\bf[ée]vrier\b|\bf[ée]vr\.?(?![A-Za-zÀ-ÿ])|\bf[ée]v\.(?![A-Za-zÀ-ÿ])/gi, "Feb"],
  [/\bmars\b/gi, "Mar"],
  [/\bavril\b|\bavr\.?(?![A-Za-zÀ-ÿ])/gi, "Apr"],
  [/\bmai\.?(?![A-Za-zÀ-ÿ])/gi, "May"],
  [/\bjuin\b/gi, "Jun"],
  [/\bjuillet\b|\bjuil\.?(?![A-Za-zÀ-ÿ])/gi, "Jul"],
  [/\bao[ûu]t\b/gi, "Aug"],
  [/\bseptembre\b|\bsept\.?(?![A-Za-zÀ-ÿ])/gi, "Sep"],
  [/\boctobre\b|\boct\.(?![A-Za-zÀ-ÿ])/gi, "Oct"],
  [/\bnovembre\b|\bnov\.(?![A-Za-zÀ-ÿ])/gi, "Nov"],
  [/\bd[ée]cembre\b|\bd[ée]c\.?(?![A-Za-zÀ-ÿ])/gi, "Dec"],
];

const EN_TO_FR_MONTHS: Array<[RegExp, string]> = [
  [/\bjanuary\b|\bjan\.?(?![A-Za-zÀ-ÿ])/gi, "Janv."],
  [/\bfebruary\b|\bfeb\.?(?![A-Za-zÀ-ÿ])/gi, "Févr."],
  [/\bmarch\b|\bmar\.?(?![A-Za-zÀ-ÿ])/gi, "Mars"],
  [/\bapril\b|\bapr\.?(?![A-Za-zÀ-ÿ])/gi, "Avr."],
  [/\bmay\b/gi, "Mai"],
  [/\bjune\b|\bjun\.?(?![A-Za-zÀ-ÿ])/gi, "Juin"],
  [/\bjuly\b|\bjul\.?(?![A-Za-zÀ-ÿ])/gi, "Juil."],
  [/\baugust\b|\baug\.?(?![A-Za-zÀ-ÿ])/gi, "Août"],
  [/\bseptember\b|\bsept?\.?(?![A-Za-zÀ-ÿ])/gi, "Sept."],
  [/\boctober\b|\boct\.?(?![A-Za-zÀ-ÿ])/gi, "Oct."],
  [/\bnovember\b|\bnov\.?(?![A-Za-zÀ-ÿ])/gi, "Nov."],
  [/\bdecember\b|\bdec\.?(?![A-Za-zÀ-ÿ])/gi, "Déc."],
];

const FR_FULL_TO_SHORT: Array<[RegExp, string]> = [
  [/\bjanvier\b|\bjanv\.?(?![A-Za-zÀ-ÿ])/gi, "Janv."],
  [/\bf[ée]vrier\b|\bf[ée]vr\.?(?![A-Za-zÀ-ÿ])|\bf[ée]v\.(?![A-Za-zÀ-ÿ])/gi, "Févr."],
  [/\bmars\b/gi, "Mars"],
  [/\bavril\b|\bavr\.?(?![A-Za-zÀ-ÿ])/gi, "Avr."],
  [/\bmai\b/gi, "Mai"],
  [/\bjuin\b/gi, "Juin"],
  [/\bjuillet\b|\bjuil\.?(?![A-Za-zÀ-ÿ])/gi, "Juil."],
  [/\bao[ûu]t\b/gi, "Août"],
  [/\bseptembre\b|\bsept\.?(?![A-Za-zÀ-ÿ])/gi, "Sept."],
  [/\boctobre\b|\boct\.?(?![A-Za-zÀ-ÿ])/gi, "Oct."],
  [/\bnovembre\b|\bnov\.?(?![A-Za-zÀ-ÿ])/gi, "Nov."],
  [/\bd[ée]cembre\b|\bd[ée]c\.?(?![A-Za-zÀ-ÿ])/gi, "Déc."],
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
  out = out
    .replace(/([A-Za-zÀ-ÿ])\.{2,}/g, "$1.")
    .replace(/([A-Za-zÀ-ÿ])\.(\d{4})/g, "$1. $2")
    .replace(/([A-Za-zÀ-ÿ])(\d{4})\b/g, "$1 $2")
    .replace(/\s{2,}/g, " ")
    .trim();
  return out;
}
