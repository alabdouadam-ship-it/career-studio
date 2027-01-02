import test from "node:test";
import assert from "node:assert/strict";
import {
  canShareToLinkedIn,
  formatDocumentShareTitle,
  resolveDocumentLinkState,
  resolveDocumentSourceState,
  resolveShowcaseState,
  shouldShowMissingSourceReassurance,
  showcasePrimaryAction,
  validateShowcaseAlias,
} from "../lib/sharing/status-model.ts";
import { getSharingFeatureFlags } from "../lib/sharing/feature-flags.ts";

test("CS-01 document link state precedence: unavailable > disabled > expired > active", () => {
  const now = Date.parse("2027-06-15T12:00:00Z");
  assert.equal(resolveDocumentLinkState({ active: true, loadFailed: true, now }), "unavailable");
  assert.equal(resolveDocumentLinkState({ active: false, expiresAt: "2027-06-01T00:00:00Z", now }), "disabled");
  assert.equal(resolveDocumentLinkState({ active: true, expiresAt: "2027-06-15T12:00:00Z", now }), "expired");
  assert.equal(resolveDocumentLinkState({ active: true, expiresAt: "2027-06-16T00:00:00Z", now }), "active");
  assert.equal(resolveDocumentLinkState({ active: true, expiresAt: null, now }), "active");
});

test("CS-01 missing source dossier reassurance only appears when link is confirmed active", () => {
  const known = new Set(["app-1"]);
  const missing = resolveDocumentSourceState({
    baseState: "other-application",
    applicationId: "app-deleted",
    knownApplicationIds: known,
  });
  assert.equal(missing, "source_missing");
  assert.equal(shouldShowMissingSourceReassurance("active", missing), true);
  assert.equal(shouldShowMissingSourceReassurance("unavailable", missing), false);
  assert.equal(shouldShowMissingSourceReassurance("disabled", missing), false);
  assert.equal(shouldShowMissingSourceReassurance("expired", missing), false);
});

test("CS-01 showcase states map to one primary CTA each", () => {
  const draft = resolveShowcaseState({ hasRow: false, active: false, externalEnabled: false, hasUnpublishedChanges: false });
  assert.equal(draft, "private_draft");
  assert.equal(showcasePrimaryAction(draft).id, "publish");

  const live = resolveShowcaseState({ hasRow: true, active: true, externalEnabled: true, hasUnpublishedChanges: false });
  assert.equal(live, "live");
  assert.equal(showcasePrimaryAction(live).id, "share");

  const changed = resolveShowcaseState({ hasRow: true, active: true, externalEnabled: true, hasUnpublishedChanges: true });
  assert.equal(changed, "live_unpublished_changes");
  assert.equal(showcasePrimaryAction(changed).id, "update");

  const offline = resolveShowcaseState({ hasRow: true, active: false, externalEnabled: true, hasUnpublishedChanges: false });
  assert.equal(offline, "offline");
  assert.equal(showcasePrimaryAction(offline).id, "republish");
});

test("CS-01 LinkedIn eligibility allows only public live showcase", () => {
  assert.equal(canShareToLinkedIn({ kind: "showcase", state: "live" }), true);
  assert.equal(canShareToLinkedIn({ kind: "showcase", state: "live_unpublished_changes" }), true);
  assert.equal(canShareToLinkedIn({ kind: "showcase", state: "private_draft" }), false);
  assert.equal(canShareToLinkedIn({ kind: "showcase", state: "offline" }), false);
  assert.equal(canShareToLinkedIn({ kind: "showcase", state: "live", passcodeProtected: true }), false);
  assert.equal(canShareToLinkedIn({ kind: "document", state: "active" }), false);
});

test("CS-02 document title prefers job + company, avoids repeating candidate name, falls back to doc type + date", () => {
  assert.equal(
    formatDocumentShareTitle({
      label: "Alice Martin",
      candidateName: "Alice Martin",
      documentMode: "both",
      application: { jobTitle: "Chargé de clientèle", company: "Société A" },
      locale: "fr",
    }),
    "Chargé de clientèle · Société A",
  );
  const fallback = formatDocumentShareTitle({
    label: "CV",
    candidateName: "Alice Martin",
    documentMode: "both",
    publishedAt: "2027-06-12T10:00:00Z",
    application: null,
    locale: "fr",
  });
  assert.match(fallback, /^CV \+ lettre · /);
});

test("CS-07 showcase alias validation rejects reserved words, bad chars, and length violations", () => {
  assert.deepEqual(validateShowcaseAlias("Alice-Martin-27"), { ok: true, alias: "alice-martin-27" });
  assert.deepEqual(validateShowcaseAlias("ab"), { ok: false, reason: "too_short" });
  assert.deepEqual(validateShowcaseAlias("a".repeat(41)), { ok: false, reason: "too_long" });
  assert.deepEqual(validateShowcaseAlias("admin"), { ok: false, reason: "reserved" });
  assert.deepEqual(validateShowcaseAlias("vitrine"), { ok: false, reason: "reserved" });
  assert.deepEqual(validateShowcaseAlias("alice--martin"), { ok: false, reason: "invalid_chars" });
  assert.deepEqual(validateShowcaseAlias("-alice"), { ok: false, reason: "invalid_chars" });
});

test("CS-07 feature flags default P2 enabled and analytics disabled unless explicitly set", () => {
  const defaults = getSharingFeatureFlags({});
  assert.equal(defaults.showcaseAnalyticsEnabled, false);
  assert.equal(defaults.showcaseThemesEnabled, true);
  assert.equal(defaults.showcaseShortUrlEnabled, true);
  assert.equal(defaults.shareExpiryEnabled, true);
  assert.equal(defaults.sharePasscodeEnabled, true);

  const toggled = getSharingFeatureFlags({
    SHOWCASE_ANALYTICS_ENABLED: "true",
    SHOWCASE_THEMES_ENABLED: "false",
    SHARE_PASSCODE_ENABLED: "false",
  });
  assert.equal(toggled.showcaseAnalyticsEnabled, true);
  assert.equal(toggled.showcaseThemesEnabled, false);
  assert.equal(toggled.sharePasscodeEnabled, false);
});
