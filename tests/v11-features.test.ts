import test from "node:test";
import assert from "node:assert/strict";
import { computeProfileCompletion } from "../lib/career/completion.ts";
import { resolveHomePriorityCard } from "../lib/career/home-priority.ts";
import { extractOfferCity } from "../lib/career/applications.ts";
import type { CareerData } from "../lib/career/types.ts";

function emptyWorkspace(): CareerData {
  return {
    profile: { name: "", title: "", email: "", phone: "", location: "", linkedin: "", website: "", drivingLicense: "", summary: "" },
    experiences: [],
    education: [],
    skills: [],
    credentials: [],
    hobbies: [],
    importedFileName: "",
    importedText: "",
    unassignedText: "",
  };
}

test("PROF-01 computeProfileCompletion evaluates only the 5 core pillars and flags readiness gaps", () => {
  const empty = computeProfileCompletion(emptyWorkspace());
  assert.equal(empty.percent, 0);
  assert.equal(empty.doneCount, 0);
  assert.equal(empty.totalCount, 5);
  assert.ok(empty.firstMissingPrompt);

  // Full 5 core pillars WITHOUT optional credentials/hobbies -> 100%
  const completeData: CareerData = {
    ...emptyWorkspace(),
    profile: {
      name: "Adam Al Abdou",
      title: "Chef de projet IT",
      email: "adam@example.com",
      phone: "",
      location: "",
      linkedin: "",
      website: "",
      drivingLicense: "",
      summary: "Chef de projet technique avec 10 ans d’expérience en pilotage de projets logiciels.",
    },
    experiences: [
      { id: "e1", role: "Chef de projet", company: "Acme", location: "Tours", startDate: "2020-01", endDate: "2023-12", current: false, description: "Pilotage de 5 produits SaaS.", skills: [] },
    ],
    education: [
      { id: "ed1", qualification: "Master Informatique", institution: "Université de Tours", location: "Tours", startDate: "2014", endDate: "2016", details: "" },
    ],
    skills: [
      { id: "s1", name: "SQL", category: "Data" },
      { id: "s2", name: "TypeScript", category: "Dev" },
      { id: "s3", name: "Agile", category: "Gestion" },
    ],
  };
  const full = computeProfileCompletion(completeData);
  assert.equal(full.percent, 100);
  assert.equal(full.readinessWarnings.length, 0);

  // Invalid date order & overlapping experiences trigger readiness warnings
  const inconsistent: CareerData = {
    ...completeData,
    experiences: [
      { id: "e1", role: "Dev", company: "Alpha", location: "", startDate: "2022-01", endDate: "2024-06", current: false, description: "Dev backend.", skills: [] },
      { id: "e2", role: "Lead", company: "Beta", location: "", startDate: "2023-01", endDate: "2024-01", current: false, description: "Lead tech.", skills: [] },
      { id: "e3", role: "QA", company: "Gamma", location: "", startDate: "2025-05", endDate: "2024-01", current: false, description: "QA.", skills: [] },
    ],
  };
  const checked = computeProfileCompletion(inconsistent);
  assert.ok(checked.readinessWarnings.some((w) => w.id.startsWith("exp-overlap:")));
  assert.ok(checked.readinessWarnings.some((w) => w.id.startsWith("exp-dates-order:")));
});

test("HOME-01 resolveHomePriorityCard covers all 6 priority states in strict order", () => {
  const now = Date.parse("2027-06-15T12:00:00.000Z");
  const today = "2027-06-15";
  const baseComplete: CareerData = {
    ...emptyWorkspace(),
    profile: { name: "Adam", title: "PM", email: "a@b.com", phone: "", location: "", linkedin: "", website: "", drivingLicense: "", summary: "Experienced IT project manager leading cross-functional teams." },
    experiences: [{ id: "e1", role: "PM", company: "Co", location: "", startDate: "2020-01", endDate: "2025-01", current: false, description: "Led teams.", skills: [] }],
    education: [{ id: "ed1", qualification: "MSc", institution: "Uni", location: "", startDate: "2015", endDate: "2017", details: "" }],
    skills: [{ id: "s1", name: "SQL", category: "" }],
  };

  // 1. New user
  assert.equal(
    resolveHomePriorityCard({ workspace: emptyWorkspace(), hasSavedWork: false, applications: [], trackers: {}, bookings: [], now, today }).kind,
    "new_user",
  );

  // 2. Interview ended (beats upcoming & follow-up)
  assert.equal(
    resolveHomePriorityCard({
      workspace: baseComplete,
      hasSavedWork: true,
      applications: [],
      trackers: {},
      bookings: [
        { id: "b-ended", status: "confirmed", starts_at: "2027-06-15T09:00:00Z", ends_at: "2027-06-15T10:00:00Z", company: "Acme" },
        { id: "b-next", status: "confirmed", starts_at: "2027-06-16T10:00:00Z", ends_at: "2027-06-16T11:00:00Z", company: "Beta" },
      ],
      now,
      today,
    }).kind,
    "interview_ended",
  );

  // 3. Upcoming interview
  assert.equal(
    resolveHomePriorityCard({
      workspace: baseComplete,
      hasSavedWork: true,
      applications: [],
      trackers: {},
      bookings: [{ id: "b-next", status: "confirmed", starts_at: "2027-06-16T10:00:00Z", ends_at: "2027-06-16T11:00:00Z", company: "Beta" }],
      now,
      today,
    }).kind,
    "interview_upcoming",
  );

  // 4. Follow-up due (applied > 7 days ago)
  assert.equal(
    resolveHomePriorityCard({
      workspace: baseComplete,
      hasSavedWork: true,
      applications: [{ id: "app-1", name: "", jobTitle: "Dev", company: "Co", updatedAt: "2027-06-01T10:00:00Z", hasTarget: true }],
      trackers: { "app-1": { application_id: "app-1", status: "applied", notes: "", events: [], revision: 1 } },
      bookings: [],
      now,
      today,
    }).kind,
    "followup_due",
  );

  // 5. Incomplete profile
  assert.equal(
    resolveHomePriorityCard({
      workspace: { ...baseComplete, education: [] },
      hasSavedWork: true,
      applications: [],
      trackers: {},
      bookings: [],
      now,
      today,
    }).kind,
    "profile_incomplete",
  );

  // 6. Active ready
  assert.equal(
    resolveHomePriorityCard({
      workspace: baseComplete,
      hasSavedWork: true,
      applications: [],
      trackers: {},
      bookings: [],
      now,
      today,
    }).kind,
    "active_ready",
  );
});

test("CAND-01 extractOfferCity extracts explicit and inline cities conservatively", () => {
  assert.equal(extractOfferCity("Lieu : Lyon\nPoste de développeur"), "Lyon");
  assert.equal(extractOfferCity("Location: Bordeaux | Full-time"), "Bordeaux");
  assert.equal(extractOfferCity("Cedar Vale QA is hiring a Software Test Engineer in Paris to verify tax calculations."), "Paris");
  assert.equal(extractOfferCity("Poste en 100% télétravail pour une équipe produit."), "Télétravail");
  assert.equal(extractOfferCity("General software engineering role with SQL and TypeScript."), "");
});
