import { suggestionKey } from "../suggestions.ts";

// Dates on career records are free text written by the user or copied from a
// CV ("Jan 2022", "03/2021", "2019", "sept. 2020", "Present"). These helpers
// read a year and, when present, a month, to sort records by date.

const MONTHS: Record<string, number> = {
  jan: 1, janv: 1, janvier: 1, january: 1,
  feb: 2, fev: 2, fevr: 2, fevrier: 2, february: 2,
  mar: 3, mars: 3, march: 3,
  apr: 4, avr: 4, avril: 4, april: 4,
  may: 5, mai: 5,
  jun: 6, juin: 6, june: 6,
  jul: 7, juil: 7, juillet: 7, july: 7,
  aug: 8, aou: 8, aout: 8, august: 8,
  sep: 9, sept: 9, septembre: 9, september: 9,
  oct: 10, octobre: 10, october: 10,
  nov: 11, novembre: 11, november: 11,
  dec: 12, decembre: 12, december: 12,
};

const ONGOING = /\b(present|current|now|today|ongoing|aujourd ?hui|actuel(le)?|en cours|maintenant)\b/;

/** Year * 100 + month (month 0 when unknown), or null when no year is written. */
export function dateValue(text: string): number | null {
  const value = suggestionKey(text).replace(/[’']/g, " ");
  const year = value.match(/\b(19|20)\d{2}\b/);
  if (!year) return null;
  const numeric = value.match(/\b(\d{1,2})\s*[/.-]\s*(?:19|20)\d{2}\b/) ?? value.match(/\b(?:19|20)\d{2}\s*[/.-]\s*(\d{1,2})\b/);
  let month = numeric ? Number(numeric[1]) : 0;
  if (!month || month > 12) {
    month = 0;
    for (const word of value.match(/[a-z]+/g) ?? []) {
      if (MONTHS[word]) { month = MONTHS[word]; break; }
    }
  }
  return Number(year[0]) * 100 + month;
}

/** True when an end date says the record is still going on ("Present", "Aujourd’hui"). */
export const isOngoing = (end: string) => ONGOING.test(suggestionKey(end).replace(/[’']/g, " "));

type Dated = { startDate: string; endDate: string; current?: boolean };

/**
 * Most recent first: ongoing records, then by end date (or start date when
 * there is no end), then by start date. Records without any date keep their
 * order after the dated ones.
 */
export function sortByRecent<T extends Dated>(items: T[]): T[] {
  const keyed = items.map((item, index) => {
    const start = dateValue(item.startDate);
    const end = item.current || isOngoing(item.endDate) ? Number.POSITIVE_INFINITY : dateValue(item.endDate) ?? start;
    return { item, index, end: end ?? null, start: start ?? end ?? null };
  });
  return keyed
    .sort((a, b) => {
      if (a.end === null || b.end === null) return a.end === null ? (b.end === null ? a.index - b.index : 1) : -1;
      return b.end - a.end || (b.start ?? 0) - (a.start ?? 0) || a.index - b.index;
    })
    .map((entry) => entry.item);
}
