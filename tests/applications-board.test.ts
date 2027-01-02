import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  applicationDisplayTitle,
  buildOfferLines,
  computeApplicationKpis,
  DEFAULT_APPLICATIONS_PAGE_SIZE,
  filterAndSortApplications,
  KANBAN_COLUMNS,
  normalizeSearchText,
  paginateApplications,
  paginateApplicationsPage,
  pruneSelectedIds,
  reconcileArchivedIds,
  resolveApplicationPrimaryCta,
  type ApplicationBoardLine,
} from "../lib/career/applications-board.ts";
import { resolveUniqueDocumentTitles } from "../lib/career/library.ts";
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

test("B1-02 diacritic-insensitive search, deterministic tie-breaks, 0% score vs unanalyzed, untitled fallback, and true pagination", () => {
  assert.equal(normalizeSearchText("Développeur Société"), "developpeur societe");

  const lines: ApplicationBoardLine[] = [
    makeLine(1, {
      name: "",
      jobTitle: "Développeur Backend",
      company: "Société Alpha",
      lastActivity: "2027-01-10T10:00:00.000Z",
      byKind: {
        match_report: [
          {
            id: "r1",
            applicationId: "00000000-0000-4000-8000-000000000001",
            kind: "match_report",
            method: "ai",
            jobTitle: "Développeur Backend",
            company: "Société Alpha",
            score: 0,
            verdict: "not_recommended",
            createdAt: "2027-01-10T10:00:00.000Z",
          },
        ],
        tailored_cv: [],
        letter: [],
      },
    }),
    makeLine(2, {
      name: "",
      jobTitle: "",
      company: "",
      lastActivity: "2027-01-10T10:00:00.000Z",
    }),
  ];

  // Diacritic-insensitive match
  const matched = filterAndSortApplications(lines, {}, { search: "developpeur alpha" });
  assert.equal(matched.length, 1);
  assert.equal(matched[0].applicationId, lines[0].applicationId);

  // Score 0% sorts ahead of unanalyzed (null) in both score_desc and score_asc
  const scoreAsc = filterAndSortApplications(lines, {}, { sortBy: "score_asc" });
  const scoreDesc = filterAndSortApplications(lines, {}, { sortBy: "score_desc" });
  assert.equal(scoreAsc[0].applicationId, lines[0].applicationId);
  assert.equal(scoreDesc[0].applicationId, lines[0].applicationId);

  // Untitled fallback uses date/time rather than generic "Untitled"
  assert.equal(applicationDisplayTitle(lines[0], "fr"), "Développeur Backend — Société Alpha");
  assert.match(applicationDisplayTitle(lines[1], "fr"), /^Brouillon du /);
  assert.match(applicationDisplayTitle(lines[1], "en"), /^Draft from /);
  assert.equal(applicationDisplayTitle({ name: "", jobTitle: "", company: "", lastActivity: "" }, "fr"), "Brouillon");

  // True pagination splits 37 items into 3 pages (15, 15, 7) and clamps out-of-range page index
  const items = Array.from({ length: 37 }, (_, i) => i + 1);
  const p0 = paginateApplicationsPage(items, 0, 15);
  assert.equal(p0.items.length, 15);
  assert.equal(p0.pageCount, 3);
  assert.equal(p0.start, 1);
  assert.equal(p0.end, 15);
  assert.equal(p0.hasPrev, false);
  assert.equal(p0.hasNext, true);

  const p2 = paginateApplicationsPage(items, 99, 15);
  assert.equal(p2.page, 2);
  assert.equal(p2.items.length, 7);
  assert.equal(p2.start, 31);
  assert.equal(p2.end, 37);
  assert.equal(p2.hasPrev, true);
  assert.equal(p2.hasNext, false);
});

test("B1-01, B2-02, and B4-02 explicit document downloads, single contextual help, and profile denominator copy", () => {
  const docLib = fs.readFileSync(path.join(process.cwd(), "components", "document-library.tsx"), "utf8");
  assert.match(docLib, /Télécharger le CV \(PDF\)/);
  assert.match(docLib, /Télécharger le CV \(Word\)/);
  assert.match(docLib, /Télécharger la lettre \(PDF\)/);
  assert.match(docLib, /Télécharger la lettre \(Word\)/);
  assert.doesNotMatch(docLib, /<ContextualHelp/);

  const profCard = fs.readFileSync(path.join(process.cwd(), "components", "profile-readiness-card.tsx"), "utf8");
  assert.match(profCard, /sections essentielles sur/);

  const completion = fs.readFileSync(path.join(process.cwd(), "lib", "career", "completion.ts"), "utf8");
  assert.match(completion, /Vérification facultative/);
  assert.match(completion, /Optional check:/);
});

test("B1 archive reconciliation: server-authoritative state overrides stale localStorage across devices", () => {
  const localIds = new Set<string>(["app-1", "app-2"]);

  // Pre-migration (no boolean `archived` on server rows) -> local fallback active
  const preMigration = reconcileArchivedIds(
    [{ id: "app-1" }, { id: "app-2" }, { id: "app-3" }],
    localIds,
  );
  assert.equal(preMigration.serverBacked, false);
  assert.deepEqual([...preMigration.ids].sort(), ["app-1", "app-2"]);

  // Post-migration: server returns archived: false for all -> stale local device does NOT re-archive
  const postMigration = reconcileArchivedIds(
    [
      { id: "app-1", archived: false },
      { id: "app-2", archived: false },
      { id: "app-3", archived: false },
    ],
    localIds,
  );
  assert.equal(postMigration.serverBacked, true);
  assert.deepEqual([...postMigration.ids], []);

  // Device B archives app-2 on server, then unarchives app-1 -> Device A with stale localIds sees exact server truth
  const synced = reconcileArchivedIds(
    [
      { id: "app-1", archived: false },
      { id: "app-2", archived: true },
      { id: "app-3", archived: false },
    ],
    localIds,
  );
  assert.equal(synced.serverBacked, true);
  assert.deepEqual([...synced.ids], ["app-2"]);
});

test("B2 resolveUniqueDocumentTitles disambiguates duplicate folder names by timestamp and stable ID", () => {
  const titles = resolveUniqueDocumentTitles(
    [
      { id: "11111111-aaaa-4aaa-8aaa-111111111111", name: "", jobTitle: "Chef de projet", company: "Acme", updatedAt: "2027-01-01T10:15:00.000Z", hasCv: true, hasLetter: false, hasDocuments: true },
      { id: "22222222-bbbb-4bbb-8bbb-222222222222", name: "", jobTitle: "Chef de projet", company: "Acme", updatedAt: "2027-01-01T14:45:00.000Z", hasCv: false, hasLetter: true, hasDocuments: true },
      { id: "33333333-cccc-4ccc-8ccc-333333333333", name: "", jobTitle: "Chef de projet", company: "Acme", updatedAt: "2027-01-01T14:45:00.000Z", hasCv: true, hasLetter: true, hasDocuments: true },
    ],
    "fr",
    "Documents sans offre",
  );

  const t1 = titles.get("11111111-aaaa-4aaa-8aaa-111111111111")!;
  const t2 = titles.get("22222222-bbbb-4bbb-8bbb-222222222222")!;
  const t3 = titles.get("33333333-cccc-4ccc-8ccc-333333333333")!;
  assert.equal(new Set([t1, t2, t3]).size, 3, `Expected 3 distinct titles, got: ${t1} | ${t2} | ${t3}`);
  assert.match(t2, /#222222/);
  assert.match(t3, /#333333/);
});

test("B1 & B2 source invariants: scroll-to-top on explicit page change, single-page selection, local-only archive label, and export cancel cleanup", () => {
  const board = fs.readFileSync(path.join(process.cwd(), "components", "applications-board.tsx"), "utf8");
  assert.match(board, /const goToPage = useCallback/);
  assert.match(board, /pendingPageScrollRef\.current = true/);
  assert.match(board, /setSelectedIds\(new Set\(\)\)/);
  assert.match(board, /prefers-reduced-motion: reduce/);
  assert.match(board, /listRef\.current\?\.scrollIntoView/);
  assert.match(board, /pagedIdSet/);
  assert.match(board, /sur cet appareil/);
  assert.match(board, /aria-live="polite"/);

  const docLib = fs.readFileSync(path.join(process.cwd(), "components", "document-library.tsx"), "utf8");
  assert.match(docLib, /<DropdownMenuLabel[^>]*doc-menu-title/);

  const ws = fs.readFileSync(path.join(process.cwd(), "components", "career-workspace.tsx"), "utf8");
  assert.match(ws, /preservePendingExport/);
  assert.match(ws, /clearPendingQuickExport\(\); setExportCheck\(null\)/);
  assert.match(ws, /createQuickExportController/);
  assert.match(board, /const updateCriteria = useCallback/);
  assert.match(board, /pruneSelectedIds/);
});

test("B1 stale selection does NOT resurface after search, filter, or sort changes (exact reviewer scenario)", () => {
  const lines: ApplicationBoardLine[] = [
    makeLine(1, { name: "Cedar Vale QA 79", jobTitle: "Software Test Engineer", company: "Cedar Vale QA", lastActivity: "2027-01-20T10:00:00.000Z" }),
    makeLine(2, { name: "Développeur C++ scientifique – Optique Boréale", jobTitle: "Développeur C++", company: "Optique Boréale", lastActivity: "2027-01-19T10:00:00.000Z" }),
    makeLine(3, { name: "Frontend Dev", jobTitle: "Frontend", company: "Acme", lastActivity: "2027-01-18T10:00:00.000Z" }),
  ];

  // Step 1: Select Cedar Vale QA 79 on Page 1
  let selected = new Set<string>([lines[0].applicationId]);

  // Step 2: Search "Boréal" -> Cedar Vale leaves visible page -> pruned immediately!
  const borealVisible = new Set(
    paginateApplicationsPage(filterAndSortApplications(lines, {}, { search: "Boréal" }), 0, 15).items.map((i) => i.applicationId),
  );
  selected = pruneSelectedIds(selected, borealVisible);
  assert.equal(selected.size, 0, "Hidden Cedar Vale selection must be pruned on search");

  // Step 3: Select Optique Boréale
  selected.add(lines[1].applicationId);
  assert.deepEqual([...selected], [lines[1].applicationId]);

  // Step 4: Clear search -> Optique Boréale stays selected (still on Page 1), Cedar Vale does NOT resurface!
  const allVisible = new Set(
    paginateApplicationsPage(filterAndSortApplications(lines, {}, { search: "" }), 0, 15).items.map((i) => i.applicationId),
  );
  selected = pruneSelectedIds(selected, allVisible);
  assert.deepEqual([...selected], [lines[1].applicationId], "Only Optique Boréale should remain selected; Cedar Vale must not return");
});
