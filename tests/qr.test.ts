import test from "node:test";
import assert from "node:assert/strict";
import { cleanQrFilename, qrMatrix, qrPath, qrSvgMarkup } from "../lib/qr.ts";

test("CS-05 qrPath preserves 2-module quiet zone default for CV LinkedIn QR", () => {
  const cvQr = qrPath("https://www.linkedin.com/in/example-candidate");
  assert.ok(cvQr);
  assert.equal(cvQr.margin, 2);
  assert.equal(cvQr.size, cvQr.moduleCount + 4);
});

test("CS-05 Share QR enforces 4-module quiet zone (DENSO WAVE) in SVG and matrix", () => {
  const longUrl = "https://careerstudio.botsify.app/p/" + "a".repeat(64);
  const shareQr = qrPath(longUrl, { margin: 4 });
  assert.ok(shareQr);
  assert.equal(shareQr.margin, 4);
  assert.equal(shareQr.size, shareQr.moduleCount + 8);

  const svg = qrSvgMarkup(longUrl, { margin: 4, pixelSize: 1024 });
  assert.ok(svg);
  assert.match(svg, /width="1024" height="1024"/);
  assert.match(svg, new RegExp(`viewBox="0 0 ${shareQr.size} ${shareQr.size}"`));
  assert.match(svg, /fill="#ffffff"/);
  assert.match(svg, /fill="#000000"/);

  const matrix = qrMatrix(longUrl, 4);
  assert.ok(matrix);
  assert.equal(matrix.totalSize, matrix.moduleCount + 8);
});

test("CS-05 cleanQrFilename strips secret tokens and produces readable filenames", () => {
  const secretToken = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const f1 = cleanQrFilename("document", `Charge de clientele ${secretToken}`, "png");
  assert.ok(!f1.includes(secretToken));
  assert.equal(f1, "charge-de-clientele-qr.png");

  const f2 = cleanQrFilename("showcase", "", "svg");
  assert.equal(f2, "vitrine-professionnelle-qr.svg");
});
