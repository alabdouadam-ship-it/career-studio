import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { minimizedCareerFacts } from "../lib/career/facts.ts";
import { redactForLog } from "../lib/safe-log.ts";
import { buildSharedCv, detectFreeTextContactDetails, SHARE_PRESETS } from "../lib/career/sharing.ts";
import { EMPTY_DATA } from "../lib/career/types.ts";

test("SEC-02 minimizedCareerFacts strips personal contact PII for AI tasks", () => {
  const synthetic = {
    ...EMPTY_DATA,
    profile: {
      ...EMPTY_DATA.profile,
      name: "Alice Synthetic",
      title: "Project Manager",
      email: "alice.synthetic@example.test",
      phone: "+33 6 11 22 33 44",
      location: "Lyon, France",
      website: "https://alice-personal.example.test",
      linkedin: "https://linkedin.com/in/alice-synthetic",
      summary: "8 years leading B2B delivery.",
    },
    experiences: [
      {
        id: "e1",
        role: "Delivery Lead",
        company: "Atelier Quartz",
        location: "Lyon",
        startDate: "2020",
        endDate: "2024",
        current: false,
        description: "Led 6 engineers.",
        notes: "",
        skills: ["Agile"],
      },
    ],
  };

  for (const task of ["analyze_job", "rewrite_cv", "generate_letter", "prepare_interview", "review_experience", "name_application"] as const) {
    const serialized = JSON.stringify(minimizedCareerFacts(synthetic, task));
    assert.ok(!serialized.includes("alice.synthetic@example.test"), `${task} must not include email`);
    assert.ok(!serialized.includes("+33 6 11 22 33 44"), `${task} must not include phone`);
    assert.ok(!serialized.includes("alice-personal.example.test"), `${task} must not include website`);
    assert.ok(!serialized.includes("linkedin.com/in/alice-synthetic"), `${task} must not include linkedin`);
    assert.ok(serialized.includes("Delivery Lead"), `${task} keeps professional experience`);
  }

  // analyze_job & prepare_interview also omit candidate name
  assert.ok(!JSON.stringify(minimizedCareerFacts(synthetic, "analyze_job")).includes("Alice Synthetic"));
  assert.ok(JSON.stringify(minimizedCareerFacts(synthetic, "generate_letter")).includes("Alice Synthetic"));
});

test("SEC-07 redactForLog strips emails, phones, API keys, Bearer tokens, JWTs, and 64-hex share tokens", () => {
  const shareToken = "a".repeat(64);
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc1234567890xyz";
  const raw = `Provider error for alice@example.test phone +33 6 12 34 56 78 Authorization: Bearer secretToken12345 key sk_test_1234567890abcdef AIzaSyDummyKeyValue1234567890 jwt ${jwt} token ${shareToken}`;
  const redacted = redactForLog(raw, 400);
  assert.ok(!redacted.includes("alice@example.test"));
  assert.ok(!redacted.includes("12 34 56 78"));
  assert.ok(!redacted.includes("secretToken12345"));
  assert.ok(!redacted.includes("sk_test_1234567890abcdef"));
  assert.ok(!redacted.includes("AIzaSyDummyKeyValue1234567890"));
  assert.ok(!redacted.includes(jwt));
  assert.ok(!redacted.includes(shareToken));
  assert.match(redacted, /\[REDACTED_EMAIL\]/);
  assert.match(redacted, /\[REDACTED_SECRET\]/);
  assert.match(redacted, /\[REDACTED_JWT\]/);
  assert.match(redacted, /\[REDACTED_TOKEN\]/);
  assert.match(redacted, /\[REDACTED_PHONE\]/);
});

test("SEC-05 & SEC-06 SHARE_PRESETS minimal omits contact fields and detectFreeTextContactDetails flags hidden PII in free text", () => {
  const data = {
    ...EMPTY_DATA,
    profile: {
      ...EMPTY_DATA.profile,
      name: "Alice Synthetic",
      email: "alice@example.test",
      phone: "+33 6 12 34 56 78",
      location: "Paris",
      website: "https://example.test",
      linkedin: "https://linkedin.com/in/alice",
      summary: "Contact me directly at alice@example.test or +33 6 12 34 56 78 for missions.",
    },
  };
  const snap = buildSharedCv(
    data,
    SHARE_PRESETS.minimal,
    { locale: "fr", theme: "cobalt", structure: "single", linkedinQr: true },
    null,
    "cv",
    "",
  );
  assert.equal(snap.profile.email, "");
  assert.equal(snap.profile.phone, "");
  assert.equal(snap.profile.website, "");
  assert.equal(snap.profile.linkedin, "");
  assert.equal(snap.linkedinQr, false);
  assert.deepEqual(detectFreeTextContactDetails(snap, SHARE_PRESETS.minimal), ["email", "phone"]);

  const cleanData = {
    ...data,
    profile: { ...data.profile, summary: "Senior operations lead focused on B2B SaaS growth." },
  };
  const cleanSnap = buildSharedCv(
    cleanData,
    SHARE_PRESETS.minimal,
    { locale: "fr", theme: "cobalt", structure: "single", linkedinQr: false },
    null,
    "cv",
    "",
  );
  assert.deepEqual(detectFreeTextContactDetails(cleanSnap, SHARE_PRESETS.minimal), []);
});

test("Sections 5-7 next.config.ts defines baseline browser security headers and deletion route notifies admin without enabling purge", () => {
  const nextConfig = readFileSync(new URL("../next.config.ts", import.meta.url), "utf8");
  for (const header of [
    "X-Content-Type-Options",
    "X-Frame-Options",
    "Strict-Transport-Security",
    "Permissions-Policy",
    "Content-Security-Policy",
  ]) {
    assert.ok(nextConfig.includes(header), `next.config.ts must define ${header}`);
  }

  const deletionRoute = readFileSync(new URL("../app/api/privacy/deletion/route.ts", import.meta.url), "utf8");
  assert.match(deletionRoute, /notifyAdminEmail/);
  assert.match(deletionRoute, /ACCOUNT_PURGE_ENABLED === "true"/);
});
