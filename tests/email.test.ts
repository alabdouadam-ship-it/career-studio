import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_FROM_EMAIL,
  escapeHtml,
  normalizeEmails,
  renderEmailHtml,
} from "../lib/email-shared.ts";

test("DEFAULT_FROM_EMAIL uses verified careerstudio.botsify.app domain", () => {
  assert.match(DEFAULT_FROM_EMAIL, /@careerstudio\.botsify\.app>/);
});

test("escapeHtml neutralizes HTML injection characters", () => {
  assert.equal(
    escapeHtml(`<script>alert("x" & 'y')</script>`),
    "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;",
  );
});

test("normalizeEmails deduplicates, lowercases, and filters invalid addresses", () => {
  assert.deepEqual(
    normalizeEmails([" Alice@Example.COM ", "bob@test.fr", "alice@example.com", "not-an-email", ""]),
    ["alice@example.com", "bob@test.fr"],
  );
});

test("renderEmailHtml escapes body content and only renders safe https/http CTA URLs", () => {
  const safe = renderEmailHtml({
    title: "Test <Title>",
    body: "Line 1\nLine 2\n\nSecond paragraph",
    ctaUrl: "https://careerstudio.botsify.app/points",
    ctaLabel: "Open Wallet",
  });
  assert.match(safe, /Test &lt;Title&gt;/);
  assert.match(safe, /Line 1<br\/>Line 2/);
  assert.match(safe, /href="https:\/\/careerstudio\.botsify\.app\/points"/);

  const unsafe = renderEmailHtml({
    title: "Unsafe CTA",
    body: "Hello",
    ctaUrl: "javascript:alert(1)",
    ctaLabel: "Click",
  });
  assert.doesNotMatch(unsafe, /javascript:/);
  assert.doesNotMatch(unsafe, /Click/);
});
