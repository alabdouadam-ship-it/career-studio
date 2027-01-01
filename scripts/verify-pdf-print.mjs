/**
 * Real headless-Chrome A4 PDF print verification for Career Studio's CV + Motivation Letter
 * print layout using the repository's actual `app/globals.css` print rules, `prepareLetterForExport`,
 * and `pdfjs-dist` across BOTH a short and a long synthetic candidate fixture.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { prepareLetterForExport } from "../lib/career/letter-header.ts";

const CHROME_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];

const browserPath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!browserPath) {
  console.error("FAIL: Neither Chrome nor Edge executable found for headless PDF printing.");
  process.exit(1);
}

const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
const workDir = mkdtempSync(join(tmpdir(), "cs-pdf-verify-"));

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function runCase(name, { profile, experiences, skills, letterText, headerOptions, compact = false }) {
  const prepared = prepareLetterForExport(letterText, profile, headerOptions);
  const htmlPath = join(workDir, `${name}.html`);
  const pdfPath = join(workDir, `${name}.pdf`);

  const expHtml = experiences
    .map(
      (exp) => `
      <div class="resume-entry">
        <div class="resume-entry-heading">
          <div><h3 class="resume-role-title">${escapeHtml(exp.role)}</h3><strong class="resume-company">${escapeHtml(exp.company)}</strong></div>
          <small class="resume-ltr-isolate">${escapeHtml(exp.dates)}</small>
        </div>
        ${Array.isArray(exp.bullets) ? `<ul class="resume-description-list">${exp.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>` : `<p>${escapeHtml(exp.description)}</p>`}
      </div>`,
    )
    .join("\n");

  const skillsHtml = `<ul class="resume-compact-skills">${skills.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ul>`;

  const letterParasHtml = prepared.bodyParagraphs
    .map((p, idx) => `<p dir="auto" class="${idx === 0 ? "letter-first-line" : ""}">${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`)
    .join("\n");

  const layoutStyle = compact
    ? "--cv-font:Arial, Helvetica, sans-serif;--cv-size:9pt;--cv-name:22pt;--cv-line:1.25;--cv-gap:12px;--cv-margin:12mm;--cv-bg:#ffffff;--cv-align:left"
    : "--cv-font:Arial, Helvetica, sans-serif;--cv-size:10pt;--cv-name:25pt;--cv-line:1.5;--cv-gap:22px;--cv-margin:18mm;--cv-bg:#ffffff;--cv-align:left";

  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>PDF-${escapeHtml(name)}</title>
  <style>${css}</style>
</head>
<body>
  <div id="print-area" class="print-area print-both" data-export-approved="true">
    <article data-custom-layout="true" style="${layoutStyle}" class="resume-paper document-theme-cobalt resume-structure-single" lang="fr">
      <header class="resume-header">
        <div class="resume-identity">
          <h1>${escapeHtml(profile.name)}</h1>
          <div class="resume-title">${escapeHtml(profile.title)}</div>
        </div>
        <div class="resume-contact-list">
          <div><span>${escapeHtml(profile.email)}</span></div>
          <div><span>${escapeHtml(profile.phone)}</span></div>
          <div><span>${escapeHtml(profile.location)}</span></div>
        </div>
      </header>
      <div class="resume-body">
        <section class="resume-section resume-summary">
          <h2>Profil</h2>
          <p>Ingénieur validation logicielle avec expérience sur des outils utilisés par plus de 70 000 personnes.</p>
        </section>
        <section class="resume-section">
          <h2>Expériences professionnelles</h2>
          ${expHtml}
        </section>
        <section class="resume-section">
          <h2>Compétences</h2>
          ${skillsHtml}
        </section>
      </div>
    </article>

    <article class="letter-paper print-letter-page cobalt" lang="fr">
      <header class="letter-paper-header">
        <div>
          <div class="resume-kicker">LETTRE DE MOTIVATION</div>
          ${prepared.senderName ? `<strong>${escapeHtml(prepared.senderName)}</strong>` : ""}
        </div>
        ${prepared.contactParts.length ? `<div>${escapeHtml(prepared.contactParts.join(" · "))}</div>` : ""}
      </header>
      <div class="letter-paper-body">
        ${letterParasHtml}
      </div>
    </article>
  </div>
</body>
</html>`;

  writeFileSync(htmlPath, html, "utf8");

  execFileSync(
    browserPath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-pdf-header-footer",
      `--print-to-pdf=${pdfPath}`,
      pathToFileURL(htmlPath).href,
    ],
    { stdio: "pipe", timeout: 30_000 },
  );

  const pdfBytes = new Uint8Array(readFileSync(pdfPath));
  const pdfByteLength = pdfBytes.byteLength;
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: pdfBytes, verbosity: 0 }).promise;

  const pageSummaries = [];
  const pageTexts = [];
  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map((item) => ("str" in item ? item.str : "")).join(" ");
    pageTexts.push(pageText);
    pageSummaries.push({
      page: p,
      widthPt: Math.round(viewport.width),
      heightPt: Math.round(viewport.height),
      chars: pageText.trim().length,
    });
  }

  const fullText = pageTexts.join("\n");
  const cvRawJoined = pageTexts.slice(0, -1).join(" ");
  const cvNonWsChars = cvRawJoined.replace(/\s+/g, "").length;
  const cvNormalizedText = cvRawJoined.replace(/\s+/g, " ").trim();
  const cvTextSha256 = createHash("sha256").update(cvNormalizedText, "utf8").digest("hex");
  const letterPageText = pageTexts[pageTexts.length - 1] ?? "";
  const isA4 = pageSummaries.every((s) => Math.abs(s.widthPt - 595) <= 4 && Math.abs(s.heightPt - 842) <= 4);

  return {
    name,
    bytes: pdfByteLength,
    numPages: doc.numPages,
    cvPages: Math.max(0, doc.numPages - 1),
    cvNonWsChars,
    cvTextSha256,
    a4Portrait: isA4,
    pages: pageSummaries,
    letterNameCount: (letterPageText.match(new RegExp(profile.name, "gi")) ?? []).length,
    letterCityCount: (letterPageText.match(/Tours/gi) ?? []).length,
    letterEmailCount: (letterPageText.match(/camille\.synth@example\.test/gi) ?? []).length,
    letterPhoneCount: (letterPageText.match(/\+33\s*6\s*12\s*34\s*56\s*78/g) ?? []).length,
    hasFrenchOrdinal1er: /1er\s+janvier\s+2027/i.test(letterPageText),
    hasPlusDe70000: /plus\s+de\s+70\s*000/i.test(fullText),
    leakedConfirmationsOrNotes: /(ISTQB Foundation|Marquer comme relu|NE PAS EXPORTER)/i.test(fullText),
  };
}

try {
  const profile = {
    name: "Camille Synth",
    title: "Ingénieur validation logicielle",
    email: "camille.synth@example.test",
    phone: "+33 6 12 34 56 78",
    location: "Tours, France",
  };

  // Letter with embedded sender name & city at top (tests deduplication in PDF!)
  const letterWithEmbeddedHeader = `Camille Synth
Tours, France

Tours, le 1er janvier 2027

Objet : Candidature au poste d’Ingénieur de validation fiscale

Madame, Monsieur,

Chez EIC, j’ai participé au développement et aux tests d’un logiciel utilisé par plus de 70 000 personnes pour le calcul de l’IR et de l’IFI.

Je serais ravi d’échanger avec votre équipe sur votre objectif qualité.

Cordialement,
Camille Synth`;

  const shortResult = await runCase("short", {
    profile,
    experiences: [
      {
        role: "Ingénieur tests",
        company: "EIC",
        dates: "Janvier 2017 – Décembre 2018",
        description: "Tests unitaires et d’intégration sur un logiciel de calcul de l’IR et de l’IFI.",
      },
    ],
    skills: ["SQL", "Tests unitaires", "Validation fiscale", "Python", "C++", "Git"],
    letterText: letterWithEmbeddedHeader,
    headerOptions: { includeEmail: true, includePhone: true, includeLocation: true },
  });

  const longResult = await runCase("long", {
    profile,
    experiences: Array.from({ length: 6 }, (_, i) => ({
      role: `Ingénieur validation ${i + 1}`,
      company: `Entreprise Synth ${i + 1}`,
      dates: `${2015 + i} – ${2016 + i}`,
      description:
        "Conception de plans de tests, validation de calculs métier complexes, contrôle de cohérence SQL, reproduction et documentation des anomalies en collaboration avec les analystes.",
    })),
    skills: [
      "SQL", "PostgreSQL", "Tests unitaires", "Tests d’intégration", "Validation fiscale",
      "Python", "C++", "Git", "CI/CD", "Linux", "Analyse d’anomalies", "Documentation technique",
      "Support développeurs", "Qualité logicielle", "Méthodes agiles", "Jira", "REST API", "TypeScript",
    ],
    letterText: letterWithEmbeddedHeader,
    headerOptions: { includeEmail: true, includePhone: false, includeLocation: true },
    compact: true,
  });

  const elevenExperiences = Array.from({ length: 11 }, (_, i) => ({
    role: `Senior QA & Validation Engineer ${i + 1}`,
    company: `Cedar Synthetic Corp ${i + 1}`,
    dates: `${2014 + Math.floor(i / 2)} – ${2015 + Math.floor(i / 2)}`,
    bullets: [
      "Designed automated regression test suites covering tax calculation rules, edge cases, and fiscal year rollovers.",
      "Verified billing and accounting consistency across PostgreSQL datasets with repeatable SQL validation queries.",
      "Investigated customer-reported defects, documented minimal reproduction steps, and coordinated release readiness with engineering.",
    ],
  }));
  const twentySkills = [
    "SQL", "PostgreSQL", "Automated Testing", "Integration Testing", "Tax Validation",
    "Python", "C++", "Git", "CI/CD", "Linux", "Defect Analysis", "Technical Documentation",
    "Developer Support", "Software Quality", "Agile Methods", "Jira", "REST API", "TypeScript",
    "Accounting", "Project Management",
  ];

  const long11Normal = await runCase("long11-normal", {
    profile,
    experiences: elevenExperiences,
    skills: twentySkills,
    letterText: letterWithEmbeddedHeader,
    headerOptions: { includeEmail: true, includePhone: false, includeLocation: true },
    compact: false,
  });

  const long11Compact = await runCase("long11-compact", {
    profile,
    experiences: elevenExperiences,
    skills: twentySkills,
    letterText: letterWithEmbeddedHeader,
    headerOptions: { includeEmail: true, includePhone: false, includeLocation: true },
    compact: true,
  });

  console.log(
    JSON.stringify(
      {
        engine: browserPath.toLowerCase().includes("chrome") ? "chrome-headless" : "edge-headless",
        short: shortResult,
        long: longResult,
        long11Normal,
        long11Compact,
      },
      null,
      2,
    ),
  );

  const shortOk =
    shortResult.numPages === 2 &&
    shortResult.a4Portrait &&
    shortResult.letterNameCount === 2 && // 1 in top header + 1 in signature (NEVER 3!)
    shortResult.letterEmailCount === 1 &&
    shortResult.letterPhoneCount === 1 &&
    shortResult.hasFrenchOrdinal1er &&
    shortResult.hasPlusDe70000 &&
    !shortResult.leakedConfirmationsOrNotes;

  const longOk =
    longResult.numPages >= 2 &&
    longResult.a4Portrait &&
    longResult.letterNameCount === 2 &&
    longResult.letterEmailCount === 1 &&
    longResult.letterPhoneCount === 0 && // Explicitly excluded via includePhone: false!
    !longResult.leakedConfirmationsOrNotes;

  const long11Ok =
    long11Normal.a4Portrait &&
    long11Compact.a4Portrait &&
    long11Normal.numPages >= 3 && // Multi-page CV (>=2 CV pages) + 1 letter page
    long11Compact.numPages < long11Normal.numPages && // Compact layout genuinely reduces page count
    long11Normal.cvNonWsChars === long11Compact.cvNonWsChars && // Exact zero text loss when compacting
    long11Normal.cvTextSha256 === long11Compact.cvTextSha256 && // Exact normalized text & reading-order equality
    long11Normal.pages.every((p) => p.chars > 0) &&
    long11Compact.pages.every((p) => p.chars > 0) &&
    !long11Normal.leakedConfirmationsOrNotes &&
    !long11Compact.leakedConfirmationsOrNotes;

  if (!shortOk || !longOk || !long11Ok) {
    console.error("PDF verification FAILED assertions.");
    process.exit(1);
  }
  console.log("Real headless Chrome PDF verification (short + long + 11-exp normal vs compact) PASSED.");
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
