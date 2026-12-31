import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { translate } from "../lib/i18n.ts";

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

test("all single-argument literal t(\"...\") calls in UI files have a French translation in lib/i18n.ts", () => {
  const i18nSrc = readFileSync(new URL("../lib/i18n.ts", import.meta.url), "utf8");
  const dictKeys = new Set<string>();
  for (const match of i18nSrc.matchAll(/"((?:[^"\\]|\\.)+)"\s*:/g)) {
    dictKeys.add(JSON.parse(`"${match[1]}"`));
  }

  const rootDir = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const files = [
    ...walkSourceFiles(join(rootDir, "components")),
    ...walkSourceFiles(join(rootDir, "app")),
  ];

  const missing: string[] = [];
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    if (!src.includes("usePreferences") && !src.includes("translate(")) continue;
    for (const match of src.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)+)"\s*\)/g)) {
      const key = JSON.parse(`"${match[1]}"`);
      if (!dictKeys.has(key)) {
        missing.push(`${file.replace(rootDir, "")}: ${JSON.stringify(key)}`);
      }
    }
  }

  assert.deepEqual(
    missing,
    [],
    `Missing French translations in lib/i18n.ts:\n${missing.join("\n")}`,
  );
});

test("recently added calendar and tracker strings translate cleanly in FR and EN", () => {
  assert.equal(translate("fr", "Replace this link?"), "Remplacer ce lien ?");
  assert.equal(translate("en", "Replace this link?"), "Replace this link?");
  assert.equal(
    translate("fr", "The old link will stop working. Appointment history is kept."),
    "L’ancien lien cessera de fonctionner. L’historique des rendez-vous est conservé.",
  );
  assert.equal(
    translate("fr", "This availability or activity will be removed from your calendar."),
    "Cette disponibilité ou activité sera retirée de votre calendrier.",
  );
});
