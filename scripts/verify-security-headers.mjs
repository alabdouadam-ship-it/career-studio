#!/usr/bin/env node
/**
 * Automated HTTP acceptance check for P0-B browser security headers.
 * Verifies actual response header VALUES (not just presence) on public routes
 * and exits non-zero if any required header is missing or non-compliant.
 *
 * Usage:
 *   node scripts/verify-security-headers.mjs [baseUrl]
 *   (defaults to https://careerstudio.botsify.app)
 */

const baseUrl = (process.argv[2] || "https://careerstudio.botsify.app").replace(/\/+$/, "");
const routes = ["/login", "/privacy"];

const CHECKS = [
  {
    header: "content-security-policy",
    validate: (v) =>
      v.includes("default-src 'self'") &&
      v.includes("frame-ancestors 'none'") &&
      v.includes("object-src 'none'") &&
      v.includes("base-uri 'self'"),
    expectation: "must include default-src 'self', frame-ancestors 'none', object-src 'none', base-uri 'self'",
  },
  {
    header: "strict-transport-security",
    validate: (v) => /max-age=\d{7,}/i.test(v),
    expectation: "must include max-age>=1000000 (31536000 expected)",
  },
  {
    header: "x-frame-options",
    validate: (v) => v.toUpperCase() === "DENY",
    expectation: "must equal DENY",
  },
  {
    header: "x-content-type-options",
    validate: (v) => v.toLowerCase() === "nosniff",
    expectation: "must equal nosniff",
  },
  {
    header: "permissions-policy",
    validate: (v) =>
      v.includes("camera=()") &&
      v.includes("geolocation=()") &&
      v.includes("microphone=(self)"),
    expectation: "must include camera=(), geolocation=(), microphone=(self)",
  },
  {
    header: "referrer-policy",
    validate: (v) => v.toLowerCase() === "strict-origin-when-cross-origin",
    expectation: "must equal strict-origin-when-cross-origin",
  },
  {
    header: "cache-control",
    validate: (v) => v.toLowerCase().includes("no-store"),
    expectation: "must include no-store",
  },
];

let failed = false;

for (const route of routes) {
  const url = `${baseUrl}${route}`;
  let res;
  try {
    res = await fetch(url, { method: "GET", redirect: "follow", cache: "no-store" });
  } catch (err) {
    console.error(`FAIL ${url}: network error (${err instanceof Error ? err.message : "unknown"})`);
    failed = true;
    continue;
  }

  console.log(`\nGET ${url} -> HTTP ${res.status}`);
  if (res.status !== 200) {
    console.error(`  FAIL status: expected 200, got ${res.status}`);
    failed = true;
  }

  for (const check of CHECKS) {
    const value = res.headers.get(check.header) ?? "";
    const ok = Boolean(value) && check.validate(value);
    if (ok) {
      console.log(`  PASS ${check.header}: ${value}`);
    } else {
      console.error(`  FAIL ${check.header}: got ${JSON.stringify(value)} (${check.expectation})`);
      failed = true;
    }
  }
}

if (failed) {
  console.error("\nSecurity header verification FAILED.");
  process.exit(1);
}
console.log("\nSecurity header verification PASSED (all required headers verified).");
