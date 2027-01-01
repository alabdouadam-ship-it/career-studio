import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SECRET_NAMES,
  decodeSecretPayload,
  parseSecretVersion,
  resolveSecretName,
} from "../lib/runtime-secrets-shared.ts";

test("parseSecretVersion extracts version numbers cleanly", () => {
  assert.equal(parseSecretVersion("projects/123456/secrets/career-studio-gemini-api-key/versions/3"), "3");
  assert.equal(parseSecretVersion("projects/myproj/secrets/foo/versions/latest"), "latest");
  assert.equal(parseSecretVersion("invalid/path"), null);
  assert.equal(parseSecretVersion(undefined), null);
});

test("decodeSecretPayload decodes base64 UTF-8 and trims surrounding whitespace", () => {
  const encoded = Buffer.from("  my-secret-value\r\n", "utf8").toString("base64");
  assert.equal(decodeSecretPayload(encoded), "my-secret-value");
  assert.equal(decodeSecretPayload(""), "");
  assert.equal(decodeSecretPayload(undefined), "");
});

test("resolveSecretName uses defaults and validates optional env overrides", () => {
  assert.equal(resolveSecretName("GEMINI_API_KEY", {}), DEFAULT_SECRET_NAMES.GEMINI_API_KEY);
  assert.equal(resolveSecretName("MISTRAL_API_KEY", {}), "career-studio-mistral-api-key");
  assert.equal(
    resolveSecretName("GEMINI_API_KEY_FALLBACK", { SECRET_NAME_GEMINI_API_KEY_FALLBACK: "custom-secret_2" }),
    "custom-secret_2",
  );
  // Unsafe override containing path traversal is ignored
  assert.equal(
    resolveSecretName("RESEND_API_KEY", { SECRET_NAME_RESEND_API_KEY: "../other-project/secret" }),
    DEFAULT_SECRET_NAMES.RESEND_API_KEY,
  );
});
