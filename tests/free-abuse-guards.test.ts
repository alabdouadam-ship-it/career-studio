import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TASK_OUTPUT_TOKENS } from "../lib/ai/engine.ts";
import { validateAIContextLength } from "../lib/ai/client.ts";
import {
  CONTEXTUALIZE_MONTHLY_LIMIT,
  MAX_CONTEXTUALIZE_CONTEXT_CHARS,
  MAX_DEFAULT_AI_CONTEXT_CHARS,
  MAX_NAME_APPLICATION_CONTEXT_CHARS,
  NAME_APPLICATION_DAILY_LIMIT,
  SUPPORT_CHAT_BURST_LIMIT,
  SUPPORT_CHAT_BURST_WINDOW_MS,
  SUPPORT_CHAT_DAILY_LIMIT,
  SUPPORT_CHAT_DAILY_WINDOW_MS,
  SlidingWindowLimiter,
  buildBoundedNameApplicationContext,
  contextTooLargeMessage,
  contextualizeMonthlyLimitMessage,
  evaluateQuota,
  maxContextCharsForTask,
  nameApplicationLimitMessage,
  supportRateLimitMessage,
} from "../lib/ai/free-abuse-guards.ts";

describe("Free-endpoint input size ceilings", () => {
  it("applies 4,000 chars for name_application, 12,000 for contextualize_transcript, and 60,000 by default", () => {
    assert.equal(maxContextCharsForTask("name_application"), 4000);
    assert.equal(maxContextCharsForTask("contextualize_transcript"), 12000);
    assert.equal(maxContextCharsForTask("rewrite_cv"), 60000);
    assert.equal(maxContextCharsForTask(undefined), 60000);
    assert.equal(MAX_NAME_APPLICATION_CONTEXT_CHARS, 4000);
    assert.equal(MAX_CONTEXTUALIZE_CONTEXT_CHARS, 12000);
    assert.equal(MAX_DEFAULT_AI_CONTEXT_CHARS, 60000);
  });

  it("reduces contextualize_transcript output token ceiling to 8192", () => {
    assert.equal(TASK_OUTPUT_TOKENS.contextualize_transcript, 8192);
  });

  it("enforces task-specific context length in validateAIContextLength without breaking 60k default", () => {
    assert.doesNotThrow(() =>
      validateAIContextLength({ task: "name_application", context: "a".repeat(4000), language: "en" }, "en"),
    );
    assert.throws(
      () => validateAIContextLength({ task: "name_application", context: "a".repeat(4001), language: "en" }, "en"),
      /4,000/,
    );

    assert.doesNotThrow(() =>
      validateAIContextLength({ task: "contextualize_transcript", context: "b".repeat(12000), language: "en" }, "en"),
    );
    assert.throws(
      () =>
        validateAIContextLength({ task: "contextualize_transcript", context: "b".repeat(12001), language: "en" }, "en"),
      /12,000/,
    );

    assert.doesNotThrow(() =>
      validateAIContextLength({ task: "rewrite_cv", context: "c".repeat(60000), language: "en" }, "en"),
    );
    assert.throws(
      () => validateAIContextLength({ task: "rewrite_cv", context: "c".repeat(60001), language: "en" }, "en"),
      /60,000/,
    );
  });

  it("bounds name_application serialized JSON strictly to <= 4,000 chars even with heavy escaping", () => {
    const hugeOffer = `${"\"quoted line\"\n".repeat(3000)}خبرة في تطوير الأنظمة`;
    const serialized = buildBoundedNameApplicationContext({
      jobTitle: "Senior Backend Engineer",
      company: "Acme \"Cloud\" Corp",
      jobOffer: hugeOffer,
    });
    assert.ok(serialized.length <= 4000, `Expected <= 4000, got ${serialized.length}`);
    const parsed = JSON.parse(serialized) as { jobTitle: string; company: string; jobOffer: string };
    assert.equal(parsed.jobTitle, "Senior Backend Engineer");
    assert.equal(parsed.company, "Acme \"Cloud\" Corp");
    assert.ok(parsed.jobOffer.length > 0);
  });
});

describe("SlidingWindowLimiter and quota evaluation", () => {
  it("enforces support chat burst (15/10m) and daily (30/24h) limits with window expiration", () => {
    let now = 1_000_000;
    const burst = new SlidingWindowLimiter(() => now);
    const daily = new SlidingWindowLimiter(() => now);

    for (let i = 0; i < SUPPORT_CHAT_BURST_LIMIT; i++) {
      assert.equal(burst.check("u1", SUPPORT_CHAT_BURST_LIMIT, SUPPORT_CHAT_BURST_WINDOW_MS), true);
      burst.record("u1", SUPPORT_CHAT_BURST_WINDOW_MS);
      daily.record("u1", SUPPORT_CHAT_DAILY_WINDOW_MS);
    }
    assert.equal(burst.check("u1", SUPPORT_CHAT_BURST_LIMIT, SUPPORT_CHAT_BURST_WINDOW_MS), false);

    // Advance 11 minutes: burst resets, daily still has 15.
    now += 11 * 60 * 1000;
    assert.equal(burst.check("u1", SUPPORT_CHAT_BURST_LIMIT, SUPPORT_CHAT_BURST_WINDOW_MS), true);
    assert.equal(daily.count("u1", SUPPORT_CHAT_DAILY_WINDOW_MS), 15);

    // Send 15 more messages -> hits 30/24h daily limit.
    for (let i = 0; i < 15; i++) {
      burst.record("u1", SUPPORT_CHAT_BURST_WINDOW_MS);
      daily.record("u1", SUPPORT_CHAT_DAILY_WINDOW_MS);
    }
    assert.equal(daily.check("u1", SUPPORT_CHAT_DAILY_LIMIT, SUPPORT_CHAT_DAILY_WINDOW_MS), false);

    // Advance past 24 hours from first batch: daily resets cleanly.
    now += SUPPORT_CHAT_DAILY_WINDOW_MS;
    assert.equal(daily.check("u1", SUPPORT_CHAT_DAILY_LIMIT, SUPPORT_CHAT_DAILY_WINDOW_MS), true);
  });

  it("merges in-memory and DB counts safely for name_application (50/day) and contextualize_transcript (200/30d)", () => {
    assert.equal(NAME_APPLICATION_DAILY_LIMIT, 50);
    assert.equal(CONTEXTUALIZE_MONTHLY_LIMIT, 200);

    assert.deepEqual(evaluateQuota({ inMemoryCount: 2, dbCount: 49, limit: NAME_APPLICATION_DAILY_LIMIT }), {
      allowed: true,
      used: 49,
    });
    assert.deepEqual(evaluateQuota({ inMemoryCount: 2, dbCount: 50, limit: NAME_APPLICATION_DAILY_LIMIT }), {
      allowed: false,
      used: 50,
    });
    assert.deepEqual(evaluateQuota({ inMemoryCount: 50, dbCount: null, limit: NAME_APPLICATION_DAILY_LIMIT }), {
      allowed: false,
      used: 50,
    });

    assert.deepEqual(evaluateQuota({ inMemoryCount: 1, dbCount: 199, limit: CONTEXTUALIZE_MONTHLY_LIMIT }), {
      allowed: true,
      used: 199,
    });
    assert.deepEqual(evaluateQuota({ inMemoryCount: 1, dbCount: 200, limit: CONTEXTUALIZE_MONTHLY_LIMIT }), {
      allowed: false,
      used: 200,
    });
  });

  it("provides distinct localized FR/EN limit messages", () => {
    assert.notEqual(contextTooLargeMessage("name_application", "fr"), contextTooLargeMessage("name_application", "en"));
    assert.notEqual(
      contextTooLargeMessage("contextualize_transcript", "fr"),
      contextTooLargeMessage("contextualize_transcript", "en"),
    );
    assert.match(nameApplicationLimitMessage("fr"), /50\/jour/);
    assert.match(nameApplicationLimitMessage("en"), /50\/day/);
    assert.match(contextualizeMonthlyLimitMessage("fr"), /200/);
    assert.match(contextualizeMonthlyLimitMessage("en"), /200/);
    assert.match(supportRateLimitMessage("fr", "daily"), /30 messages\/jour/);
    assert.match(supportRateLimitMessage("en", "daily"), /30 messages\/day/);
    assert.notEqual(supportRateLimitMessage("fr", "burst"), supportRateLimitMessage("fr", "daily"));
  });
});
