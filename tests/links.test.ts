import { test } from "node:test";
import assert from "node:assert/strict";
import { linkedinHref, shortLink, toHref } from "../lib/links.ts";
import { qrPath } from "../lib/qr.ts";

test("links become safe clickable addresses", () => {
  assert.equal(toHref("linkedin.com/in/adele"), "https://linkedin.com/in/adele");
  assert.equal(toHref(" https://www.example.fr/portfolio/ "), "https://www.example.fr/portfolio/");
  assert.equal(toHref("http://example.fr"), "http://example.fr/");
  for (const unsafe of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "not a link", "localhost:3000", ""]) {
    assert.equal(toHref(unsafe), null, unsafe);
  }
});

test("LinkedIn handles, partial addresses, and full URLs are accepted", () => {
  assert.equal(linkedinHref("adele-martin"), "https://www.linkedin.com/in/adele-martin");
  assert.equal(linkedinHref("in/adele-martin/"), "https://www.linkedin.com/in/adele-martin");
  assert.equal(linkedinHref("@adele-martin"), "https://www.linkedin.com/in/adele-martin");
  assert.equal(linkedinHref("linkedin.com/in/adèle"), "https://linkedin.com/in/ad%C3%A8le");
  assert.equal(linkedinHref("https://www.linkedin.com/in/adele-martin/?trk=x"), "https://www.linkedin.com/in/adele-martin/?trk=x");
  assert.equal(linkedinHref("javascript:alert(1)"), null);
});

test("short labels drop scheme, www, query, and trailing slash", () => {
  assert.equal(shortLink("https://www.linkedin.com/in/adele-martin/?trk=x"), "linkedin.com/in/adele-martin");
  assert.equal(shortLink("https://linkedin.com/in/ad%C3%A8le"), "linkedin.com/in/adèle");
  assert.equal(shortLink("https://example.fr/"), "example.fr");
  const long = shortLink("https://example.fr/" + "section/".repeat(10) + "profile");
  assert.ok(long.length <= 48 && long.endsWith("profile"), long);
});

test("QR codes encode a LinkedIn address as a square SVG path", () => {
  const code = qrPath("https://www.linkedin.com/in/adele-martin");
  assert.ok(code);
  const modules = code.size - 4; // 2-module quiet zone on each side
  assert.equal((modules - 17) % 4, 0, "a QR code has 17 + 4 × version modules");
  assert.ok(modules <= 37, "a short URL fits in a small, easily scanned code");
  assert.match(code.path, /^(M\d+ \d+h1v1h-1z)+$/);
  assert.equal(qrPath("x".repeat(5000)), null, "too long to encode");
});
