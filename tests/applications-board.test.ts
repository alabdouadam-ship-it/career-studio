import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOfferLines,
  computeApplicationKpis,
  DEFAULT_APPLICATIONS_PAGE_SIZE,
  filterAndSortApplications,
  KANBAN_COLUMNS,
  paginateApplications,
  resolveApplicationPrimaryCta,
  type ApplicationBoardLine,
} from "../lib/career/applications-board.ts";
import type { Tracker } from "../lib/career/tracker.ts";

function makeLine(index: number, overrides: Partial<ApplicationBoardLine> = {}): ApplicationBoardLine {
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
  return {
    applicationId: id,
    name: "",
    jobTitle: `Engineer ${index}`,
    company: `Company ${index}`,
    lastActivity: `2027-01-${String((index % 28) + 1).padStart(2, "0")}T10:00:00.000Z`,
    byKind: {
      match_report: [],
      tailored_cv: [],
      letter: [],
    },
    ...overrides,
  };
}

test("CAND-01 computeApplicationKpis counts active statuses and separates archived applications", () => {
  const lines = [makeLine(1), makeLine(2), makeLine(3), makeLine(4), makeLine(5)];
  const trackers: Record<string, Pick<Tracker, "status">> = {
    [lines[0].applicationId]: { status: "preparing" },
    [lines[1].applicationId]: { status: "applied" },
    [lines[2].applicationId]: { status: "interview" },
    [lines[3].applicationId]: { status: "offer" },
    [lines[4].applicationId]: { status: "applied" },
  };
  const archived = new Set<string>([lines[4].applicationId]);

  const kpis = computeApplicationKpis(lines, trackers, archived);
  assert.deepEqual(kpis, { total: 4, applied: 1, interview: 1, offer: 1, archived: 1 });
});

test("CAND-01 resolveApplicationPrimaryCta maps every status to its contextual primary action", () => {
  assert.equal(resolveApplicationPrimaryCta("preparing").kind, "continue");
  assert.equal(resolveApplicationPrimaryCta("preparing").fr, "Continuer");
  assert.equal(resolveApplicationPrimaryCta("applied").kind, "open");
  assert.equal(resolveApplicationPrimaryCta("applied").fr, "Ouvrir");
  assert.equal(resolveApplicationPrimaryCta("interview").kind, "prepare");
  assert.equal(resolveApplicationPrimaryCta("interview").fr, "Préparer");
  assert.equal(resolveApplicationPrimaryCta("offer").kind, "open");
  assert.equal(resolveApplicationPrimaryCta("rejected").kind, "open");
  assert.equal(resolveApplicationPrimaryCta("withdrawn").kind, "open");
});

test("CAND-01 & PERF-01 filterAndSortApplications handles search, archive, score sort, and 200 items well under 200ms", () => {
  const lines: ApplicationBoardLine[] = Array.from({ length: 200 }, (_, i) =>
    makeLine(i + 1, {
      jobTitle: i === 42 ? "Développeur Full Stack" : `Role ${i + 1}`,
      company: i === 42 ? "Société ABC" : `Corp ${i + 1}`,
      byKind: {
        match_report: [
          {
            id: `rep-${i}`,
            applicationId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
            kind: "match_report",
            method: "ai",
            jobTitle: `Role ${i + 1}`,
            company: `Corp ${i + 1}`,
            score: (i * 7) % 101,
            verdict: "apply",
            createdAt: "2027-01-15T10:00:00.000Z",
          },
        ],
        tailored_cv: [],
        letter: [],
      },
    }),
  );
  const trackers: Record<string, Pick<Tracker, "status">> = {
    [lines[42].applicationId]: { status: "applied" },
  };
  const archived = new Set<string>([lines[0].applicationId]);

  const start = performance.now();
  const bySearch = filterAndSortApplications(lines, trackers, { search: "Société ABC", archivedIds: archived });
  const byScoreDesc = filterAndSortApplications(lines, trackers, { sortBy: "score_desc", archivedIds: archived });
  const withArchived = filterAndSortApplications(lines, trackers, { showArchived: true, archivedIds: archived });
  const elapsedMs = performance.now() - start;

  assert.equal(bySearch.length, 1);
  assert.equal(bySearch[0].applicationId, lines[42].applicationId);
  assert.equal(byScoreDesc.length, 199);
  assert.equal(byScoreDesc[0].byKind.match_report[0].score, 100);
  assert.equal(withArchived.length, 200);
  assert.ok(elapsedMs < 200, `Expected filter/sort < 200ms, got ${elapsedMs.toFixed(1)}ms`);
});

test("CAND-01 paginateApplications limits initial page to 15 items and reports remaining count", () => {
  assert.equal(DEFAULT_APPLICATIONS_PAGE_SIZE, 15);
  const items = Array.from({ length: 37 }, (_, i) => i);
  const page1 = paginateApplications(items, DEFAULT_APPLICATIONS_PAGE_SIZE);
  assert.equal(page1.items.length, 15);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.remaining, 22);

  const pageAll = paginateApplications(items, 45);
  assert.equal(pageAll.items.length, 37);
  assert.equal(pageAll.hasMore, false);
  assert.equal(pageAll.remaining, 0);

  assert.equal(KANBAN_COLUMNS.length, 5);
  const built = buildOfferLines([], [{ id: "a1", name: "My App", jobTitle: "Dev", company: "Co", updatedAt: "2027-01-01" }]);
  assert.equal(built.length, 1);
  assert.equal(built[0].name, "My App");
});
