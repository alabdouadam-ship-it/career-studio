import { profilePrompts, type ProfilePrompt } from "./completion.ts";
import { dateValue, isOngoing } from "./chronology.ts";
import { findDuplicateSkills } from "./skill-tools.ts";
import type { CareerData } from "./types.ts";

export type CleanupTarget = Omit<ProfilePrompt, "section"> & { section: ProfilePrompt["section"] | "credential" };
export type CleanupFinding = { id: string; snapshot: string; kind: "missing" | "duplicate" | "dates"; message: string; targets: CleanupTarget[] };
// Canonical snapshots make dismissals independent of property and list ordering.
export function snapshot(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(snapshot).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => JSON.stringify(key) + ":" + snapshot(item)).join(",") + "}";
  return JSON.stringify(value) ?? "null";
}
type Range = { min: number; max: number };
/** Conservative ranges: a year-only date is not treated as January. */
export function cleanupDate(text: string): Range | null {
  const value = text.trim();
  const european = value.match(/^(\d{1,2})[/.](\d{1,2})[/.]((?:19|20)\d{2})$/);
  if (european) return cleanupDate(european[3] + "-" + european[2].padStart(2, "0") + "-" + european[1].padStart(2, "0"));
  if (/^(19|20)\d{2}$/.test(value)) return { min: Number(value) * 10000 + 101, max: Number(value) * 10000 + 1231 };
  const iso = value.match(/^((?:19|20)\d{2})-(\d{2})-(\d{2})$/);
  if (iso) {
    const date = new Date(value + "T12:00:00Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
    const n = Number(iso[1]) * 10000 + Number(iso[2]) * 100 + Number(iso[3]);
    return { min: n, max: n };
  }
  if (!/^(?:(?:19|20)\d{2}[-/.]\d{1,2}|\d{1,2}[-/.](?:19|20)\d{2}|[a-zÀ-ÿ]+(?:\.\s*|\s+)(?:19|20)\d{2})$/i.test(value)) return null;
  const numeric = value.match(/^(?:19|20)\d{2}[-/.](\d{1,2})$/) ?? value.match(/^(\d{1,2})[-/.](?:19|20)\d{2}$/);
  if (numeric && (+numeric[1] < 1 || +numeric[1] > 12)) return null;
  const parsed = dateValue(value);
  if (!parsed || parsed % 100 === 0) return null;
  const year = Math.floor(parsed / 100), month = parsed % 100;
  return { min: parsed * 100 + 1, max: parsed * 100 + new Date(year, month, 0).getDate() };
}
export function cleanupFindings(data: CareerData, today = new Date()): CleanupFinding[] {
  const findings: CleanupFinding[] = [];
  const lists = { experience: data.experiences, education: data.education, skill: data.skills, credential: data.credentials };
  const add = (id: string, kind: CleanupFinding["kind"], message: string, targets: CleanupTarget[], records: unknown) => findings.push({ id, kind, message, targets, snapshot: snapshot(records) });
  for (const prompt of profilePrompts(data)) {
    const records = prompt.section === "profile" ? data.profile : prompt.recordId ? lists[prompt.section].find((item) => item.id === prompt.recordId) : lists[prompt.section];
    add(prompt.id, "missing", prompt.message, [prompt], records);
  }
  for (const item of data.education) if (!item.qualification.trim()) add("qualification:" + item.id, "missing", "Add a qualification to this education", [{ id: item.id, section: "education", recordId: item.id, field: "qualification", message: "", subject: item.institution }], item);
  const key = (value: string) => value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
  for (const section of ["skill", "experience", "education"] as const) {
    const records = lists[section];
    const groups = section === "skill" ? findDuplicateSkills(data.skills) : [...records.reduce((map, item) => {
      const first = "role" in item ? item.role : "qualification" in item ? item.qualification : "";
      const second = "company" in item ? item.company : "institution" in item ? item.institution : "";
      if (first.trim() && second.trim()) { const k = snapshot([key(first), key(second)]); map.set(k, [...(map.get(k) ?? []), item]); }
      return map;
    }, new Map<string, Array<(typeof records)[number]>>()).values()].filter((group) => group.length > 1);
    for (const group of groups) {
      const ordered = [...group].sort((a, b) => a.id.localeCompare(b.id));
      add("duplicate:" + section + ":" + ordered[0].id, "duplicate", "Possible duplicate records — review before changing anything", ordered.map((item) => ({ id: item.id, section, recordId: item.id, message: "", subject: "name" in item ? item.name : "role" in item ? item.role + " · " + item.company : item.qualification + " · " + item.institution })), ordered);
    }
  }
  const now = today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
  for (const section of ["experience", "education", "credential"] as const) for (const item of lists[section]) {
    const startField = "issueDate" in item ? "issueDate" : "startDate";
    const endField = "expiryDate" in item ? "expiryDate" : "endDate";
    const startText = "issueDate" in item ? item.issueDate : item.startDate;
    const endText = "expiryDate" in item ? item.expiryDate : item.endDate;
    const start = cleanupDate(startText), end = cleanupDate(endText);
    const subject = "role" in item ? item.role + " · " + item.company : "qualification" in item ? item.qualification : item.name;
    const flag = (rule: string, message: string, field: string) => add(rule + ":" + item.id, "dates", message, [{ id: item.id, recordId: item.id, section, field, message, subject }], item);
    if (startText.trim() && !start) flag("start-unreadable", "Review an unreadable start date", startField);
    if (endText.trim() && !end && !isOngoing(endText)) flag("end-unreadable", "Review an unreadable end date", endField);
    if (start && end && end.max < start.min) flag("reversed", "End date is before start date", endField);
    if ("current" in item && item.current && endText.trim() && !isOngoing(endText)) flag("current-end", "Current role has an end date", endField);
    if ((start && start.min > now) || (section !== "credential" && end && end.min > now)) flag("future", "Review future dates — planned dates may be correct", start && start.min > now ? startField : endField);
  }
  // Employment type is not stored. Overlaps are suggestions, never errors.
  for (let a = 0; a < data.experiences.length; a++) for (let b = a + 1; b < data.experiences.length; b++) {
    const pair = [data.experiences[a], data.experiences[b]].sort((x, y) => x.id.localeCompare(y.id));
    const ranges = pair.map((item) => ({ start: cleanupDate(item.startDate), end: item.current || isOngoing(item.endDate) ? { min: now, max: now } : cleanupDate(item.endDate) }));
    if (ranges.every((range) => range.start && range.end && range.start.max < range.end.min) && Math.max(...ranges.map((r) => r.start!.max)) < Math.min(...ranges.map((r) => r.end!.min))) {
      add("overlap:" + pair.map((item) => item.id).join(":"), "dates", "Possible overlapping roles — parallel work may be correct", pair.map((item) => ({ id: item.id, recordId: item.id, section: "experience", field: "startDate", message: "", subject: item.role + " · " + item.company })), pair);
    }
  }
  return findings;
}
