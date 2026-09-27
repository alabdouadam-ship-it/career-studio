import { test } from "node:test";
import assert from "node:assert/strict";
import { accountFromClaims, accountInitials } from "../lib/account.ts";

test("Google profile from Supabase claims becomes the account identity", () => {
  const account = accountFromClaims({
    email: "ada@example.com",
    user_metadata: { full_name: "Ada  Martin Dubois", given_name: "Ada", family_name: "Martin Dubois", avatar_url: "https://lh3.googleusercontent.com/a/abc=s96-c" },
  });
  assert.deepEqual(account, {
    fullName: "Ada Martin Dubois", givenName: "Ada", familyName: "Martin Dubois",
    email: "ada@example.com", avatarUrl: "https://lh3.googleusercontent.com/a/abc=s96-c",
  });
  assert.equal(accountInitials(account), "AM");
});

test("first and last names are derived from the full name when Google does not send them", () => {
  const account = accountFromClaims({ user_metadata: { name: "Jean-Luc Picard", email: "jl@example.com", picture: "https://lh3.googleusercontent.com/p" } });
  assert.equal(account.givenName, "Jean-Luc");
  assert.equal(account.familyName, "Picard");
  assert.equal(account.email, "jl@example.com");
  assert.equal(account.avatarUrl, "https://lh3.googleusercontent.com/p");
});

test("untrusted pictures and malformed metadata are ignored", () => {
  for (const avatar_url of ["http://lh3.googleusercontent.com/a", "https://evil.example/a.png", "javascript:alert(1)", "https://googleusercontent.com.evil.example/a"]) {
    assert.equal(accountFromClaims({ user_metadata: { avatar_url } }).avatarUrl, "");
  }
  const empty = accountFromClaims({ user_metadata: "not an object" });
  assert.deepEqual(empty, { fullName: "", givenName: "", familyName: "", email: "", avatarUrl: "" });
  assert.equal(accountInitials(empty), "?");
});
