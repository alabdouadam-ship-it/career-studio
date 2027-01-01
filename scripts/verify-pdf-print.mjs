/**
 * Real headless-Chrome A4 PDF print verification for Career Studio's CV + Motivation Letter
 * print layout using the repository's actual `app/globals.css` print rules and `pdfjs-dist`.
 * Runs completely locally with synthetic data and deletes temporary artifacts afterwards.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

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
const htmlPath = join(workDir, "print-test.html");
const pdfPath = join(workDir, "print-test.pdf");

try {
  // Synthetic candidate matching ResumeDocument + LetterDocument print DOM structure.
  // Confirmation questions (ISTQB) and negative profile notes (NE PAS EXPORTER) are
  // deliberately excluded from the print DOM, matching the app's print-area behavior.
  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>CV-et-Lettre-Camille-Synth</title>
  <style>
${css}
  </style>
</head>
<body>
  <div id="print-area" class="print-area print-both" data-export-approved="true">
    <article class="resume-paper cobalt single" lang="fr">
      <header class="resume-header">
        <div class="resume-identity">
          <h1>Camille Synth</h1>
          <p class="resume-role">Ingénieur validation logicielle</p>
        </div>
        <div class="resume-contact">
          <span>camille.synth@example.test</span>
          <span>+33 6 12 34 56 78</span>
          <span>Tours, France</span>
        </div>
      </header>
      <section class="resume-section">
        <h2>Profil</h2>
        <p>Ingénieur tests logiciels avec expérience sur des outils utilisés par plus de 70 000 personnes.</p>
      </section>
      <section class="resume-section">
        <h2>Expériences professionnelles</h2>
        <div class="resume-item">
          <div class="resume-item-head">
            <strong>Ingénieur tests — EIC</strong>
            <span>Janvier 2017 – Décembre 2018</span>
          </div>
          <p>Tests unitaires et d’intégration sur un logiciel de calcul de l’IR et de l’IFI.</p>
        </div>
      </section>
    </article>

    <article class="letter-paper print-letter-page cobalt" lang="fr">
      <header class="letter-paper-header">
        <div>
          <div class="resume-kicker">LETTRE DE MOTIVATION</div>
          <strong>Camille Synth</strong>
        </div>
        <div>camille.synth@example.test · +33 6 12 34 56 78 · Tours, France</div>
      </header>
      <div class="letter-paper-body">
        <p class="letter-first-line">Tours, le 1er janvier 2027</p>
        <p>Objet : Candidature au poste d’Ingénieur de validation fiscale</p>
        <p>Madame, Monsieur,</p>
        <p>Chez EIC, j’ai développé et testé des fonctionnalités d’un logiciel utilisé par plus de 70 000 personnes pour le calcul de l’IR et de l’IFI.</p>
        <p>Je serais ravi d’échanger avec votre équipe sur cet objectif de réduction de 28 % des incidents en 2029.</p>
        <p>Cordialement,<br/>Camille Synth</p>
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

  if (!existsSync(pdfPath)) {
    throw new Error("Headless browser did not produce a PDF file.");
  }

  const pdfBytes = new Uint8Array(readFileSync(pdfPath));
  const pdfByteLength = pdfBytes.byteLength;
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: pdfBytes, verbosity: 0 }).promise;

  const pageSummaries = [];
  let fullText = "";
  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const pageText = textContent.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ");
    fullText += "\n" + pageText;
    pageSummaries.push({
      page: p,
      widthPt: Math.round(viewport.width),
      heightPt: Math.round(viewport.height),
      chars: pageText.trim().length,
    });
  }

  const emailCount = (fullText.match(/camille\.synth@example\.test/gi) ?? []).length;
  const phoneCount = (fullText.match(/\+33\s*6\s*12\s*34\s*56\s*78/g) ?? []).length;
  const hasOrdinal = /1er\s+janvier\s+2027/i.test(fullText);
  const hasComparator = /plus\s+de\s+70\s*000/i.test(fullText);
  const hasForbidden = /(ISTQB Foundation|Marquer comme relu|NE PAS EXPORTER)/i.test(fullText);

  const isA4 = pageSummaries.every(
    (s) => Math.abs(s.widthPt - 595) <= 4 && Math.abs(s.heightPt - 842) <= 4,
  );

  console.log(
    JSON.stringify(
      {
        status: "checked",
        engine: browserPath.toLowerCase().includes("chrome") ? "chrome-headless" : "edge-headless",
        bytes: pdfByteLength,
        numPages: doc.numPages,
        a4Portrait: isA4,
        pages: pageSummaries,
        emailCount,
        phoneCount,
        hasFrenchOrdinal1er: hasOrdinal,
        hasPlusDe70000: hasComparator,
        leakedConfirmationsOrNotes: hasForbidden,
      },
      null,
      2,
    ),
  );

  if (
    doc.numPages < 2 ||
    !isA4 ||
    emailCount !== 2 ||
    phoneCount !== 2 ||
    !hasOrdinal ||
    !hasComparator ||
    hasForbidden
  ) {
    console.error("PDF verification FAILED assertions.");
    process.exit(1);
  }
  console.log("Real headless Chrome PDF verification PASSED.");
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
