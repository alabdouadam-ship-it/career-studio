import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canAnalyzeJobOffer, MIN_ANALYZE_OFFER_CHARS } from "../lib/career/applications.ts";

test("P1 empty/short offer guard rejects 2-char input and accepts complete job offers", () => {
  assert.equal(MIN_ANALYZE_OFFER_CHARS, 30);
  assert.equal(canAnalyzeJobOffer("QA", true, false), false);
  assert.equal(canAnalyzeJobOffer("   short offer   ", true, false), false);
  assert.equal(
    canAnalyzeJobOffer("Développeur Full-Stack React/Node.js — CDI à Paris, 3 ans d'expérience.", true, false),
    true,
  );
  assert.equal(
    canAnalyzeJobOffer("Développeur Full-Stack React/Node.js — CDI à Paris, 3 ans d'expérience.", false, false),
    false,
  );
  assert.equal(
    canAnalyzeJobOffer("Développeur Full-Stack React/Node.js — CDI à Paris, 3 ans d'expérience.", true, true),
    false,
  );
});

test("P0 support assistant drawer enforces 3-row CSS grid, shrinkable log, 100dvh mobile sheet, and chips inside scroll area", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.help-chat-drawer\s*\{[^}]*grid-template-rows:\s*auto minmax\(0,\s*1fr\) auto/);
  assert.match(css, /\.help-chat-messages\s*\{[^}]*min-height:\s*0;/);
  assert.match(css, /@media\s*\(max-width:\s*640px\)[\s\S]*?\.help-chat-drawer\s*\{[^}]*height:\s*100dvh;/);

  const supportSrc = readFileSync(new URL("../components/support-help-center.tsx", import.meta.url), "utf8");
  const messagesIdx = supportSrc.indexOf('className="help-chat-messages"');
  const chipsIdx = supportSrc.indexOf('className="help-starter-chips"');
  const formIdx = supportSrc.indexOf('className="help-chat-form"');
  assert.ok(messagesIdx > 0 && chipsIdx > messagesIdx && formIdx > chipsIdx, "starter chips sit inside scrollable messages above form");
});

test("P1 showcase editor separates private draft save from live publish and uses collapsible section accordions", () => {
  const memberDir = readFileSync(new URL("../components/member-directory.tsx", import.meta.url), "utf8");
  assert.match(memberDir, /saveDraft\(false\)/);
  assert.match(memberDir, /Enregistrer le brouillon privé/);
  assert.match(memberDir, /Publier les modifications sur le lien/);
  assert.doesNotMatch(memberDir, /href=\{"\/exchanges\?/);

  const sections = readFileSync(new URL("../components/directory-sections.tsx", import.meta.url), "utf8");
  assert.match(sections, /className="directory-section-edit directory-section-accordion"/);
  assert.match(sections, /<summary[\s\S]*?className="directory-section-summary"/);
});

test("P1/P2 workspace places profile-tools below ProfileView, avoids 'points à compléter', and enforces >= 3:1 light input border contrast", () => {
  const workspace = readFileSync(new URL("../components/career-workspace.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(workspace, /points à compléter/);
  assert.match(workspace, /informations à compléter/);

  const profileBlockIdx = workspace.indexOf('{view === "profile" && (');
  const profileViewIdx = workspace.indexOf("<ProfileView", profileBlockIdx);
  const profileToolsIdx = workspace.indexOf('className="panel profile-tools"', profileBlockIdx);
  assert.ok(profileBlockIdx > 0 && profileViewIdx > profileBlockIdx && profileToolsIdx > profileViewIdx, "profile-tools renders after ProfileView");

  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /border-color:\s*#6e7b91;/);
});
