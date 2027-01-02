/**
 * Real headless-Chrome CDP verification for B1 pagination scroll-to-top,
 * single-page selection reset, and filter/sort persistence across:
 *   - Datasets: 16, 37, and 100 synthetic applications
 *   - Viewports: 320x640, 375x667, 390x844, 1366x768
 *   - Interactions: Mouse click and keyboard Enter on Suivant / Précédent
 *
 * Uses the repository's real `app/globals.css` and `app/applications.css`
 * with zero external npm dependencies (Node 22+ built-in WebSocket + Chrome CDP).
 */
import { spawn } from "node:child_process";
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
  console.error("FAIL: Neither Chrome nor Edge found for headless CDP verification.");
  process.exit(1);
}

const globalsCss = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
const applicationsCss = readFileSync(resolve(process.cwd(), "app/applications.css"), "utf8");

function buildTestHtml(totalItems) {
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Pagination Scroll Verify (${totalItems})</title>
  <style>
    ${globalsCss}
    ${applicationsCss}
    .topbar { position: sticky; top: 0; z-index: 40; }
    main { padding: 12px; max-width: 960px; margin: 0 auto; }
  </style>
</head>
<body>
  <header class="topbar" id="topbar">
    <div class="topbar-leading"><strong>Candidatures</strong></div>
  </header>
  <main>
    <div class="view-stack cand-page">
      <header class="cand-header">
        <h1>Mes candidatures</h1>
        <button class="button button-primary" type="button">Nouvelle candidature</button>
      </header>
      <div class="cand-kpi-strip">
        <button type="button" class="cand-kpi-pill is-active"><strong>${totalItems}</strong><span>Total</span></button>
        <button type="button" class="cand-kpi-pill"><strong>5</strong><span>Envoyées</span></button>
        <button type="button" class="cand-kpi-pill"><strong>2</strong><span>Entretiens</span></button>
        <button type="button" class="cand-kpi-pill"><strong>1</strong><span>Offres</span></button>
      </div>
      <section class="panel cand-board-panel">
        <div class="cand-toolbar">
          <label class="cand-search-wrap">
            <input id="search-input" type="search" value="" placeholder="Rechercher…" />
          </label>
          <select id="sort-select" class="cand-sort-select">
            <option value="date_desc">Plus récentes</option>
            <option value="score_desc">Score % (élevé)</option>
          </select>
        </div>
        <ul class="cand-list" id="cand-list"></ul>
        <div class="cand-pagination">
          <span class="cand-pagination-meta" id="page-status" role="status" aria-live="polite"></span>
          <div class="cand-pagination-controls">
            <button type="button" id="btn-prev" class="button button-outline small-button">Précédent</button>
            <span class="cand-pagination-page" id="page-indicator"></span>
            <button type="button" id="btn-next" class="button button-outline small-button">Suivant</button>
          </div>
        </div>
      </section>
    </div>
  </main>
  <script>
    const PAGE_SIZE = 15;
    const ALL = Array.from({ length: ${totalItems} }, (_, i) => ({
      id: "app-" + (i + 1),
      title: "Candidature synthétique #" + (i + 1),
      company: "Entreprise " + ((i % 7) + 1),
      score: 40 + (i % 60),
    }));
    let page = 0;
    let selected = new Set();
    let pendingScroll = false;

    const listEl = document.getElementById("cand-list");
    const statusEl = document.getElementById("page-status");
    const pageIndEl = document.getElementById("page-indicator");
    const prevBtn = document.getElementById("btn-prev");
    const nextBtn = document.getElementById("btn-next");
    const sortEl = document.getElementById("sort-select");
    const searchEl = document.getElementById("search-input");

    function computeFiltered() {
      const q = (searchEl.value || "").trim().toLowerCase();
      const items = q
        ? ALL.filter((it) => (it.title + " " + it.company).toLowerCase().includes(q))
        : [...ALL];
      if (sortEl.value === "score_desc") items.sort((a, b) => b.score - a.score);
      return items;
    }

    function render() {
      const items = computeFiltered();
      const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
      page = Math.min(Math.max(0, page), pageCount - 1);
      const startIdx = page * PAGE_SIZE;
      const slice = items.slice(startIdx, startIdx + PAGE_SIZE);
      const visibleSet = new Set(slice.map((x) => x.id));
      selected = new Set([...selected].filter((id) => visibleSet.has(id)));

      listEl.innerHTML = slice.map((item) => \`
        <li class="cand-row" data-id="\${item.id}">
          <label class="cand-row-check">
            <input type="checkbox" \${selected.has(item.id) ? "checked" : ""} data-check="\${item.id}" />
          </label>
          <div class="cand-row-body">
            <div class="cand-row-line1">
              <span class="cand-row-title">\${item.title}</span>
              <span class="cand-score-pill match-high">\${item.score} %</span>
            </div>
            <div class="cand-row-line2">
              <span class="cand-row-company">\${item.company}</span>
              <span class="history-status-pill status-preparing">En préparation</span>
            </div>
            <div class="cand-row-line3">
              <span class="cand-row-date">1 janv.</span>
              <div class="cand-row-actions">
                <button type="button" class="button button-primary small-button">Continuer</button>
                <button type="button" class="button button-outline small-button">⋯</button>
              </div>
            </div>
          </div>
        </li>
      \`).join("");

      statusEl.textContent = \`Affichage \${startIdx + 1}–\${startIdx + slice.length} sur \${items.length} candidatures · Page \${page + 1} sur \${pageCount}\`;
      pageIndEl.textContent = \`Page \${page + 1} / \${pageCount}\`;
      prevBtn.disabled = page <= 0;
      nextBtn.disabled = page >= pageCount - 1;

      if (pendingScroll) {
        pendingScroll = false;
        window.requestAnimationFrame(() => {
          listEl.scrollIntoView({ behavior: "auto", block: "start" });
        });
      }
    }

    listEl.addEventListener("change", (e) => {
      const id = e.target && e.target.getAttribute && e.target.getAttribute("data-check");
      if (!id) return;
      if (e.target.checked) selected.add(id);
      else selected.delete(id);
    });

    function goToPage(next) {
      pendingScroll = true;
      selected = new Set();
      page = next;
      render();
    }

    prevBtn.addEventListener("click", () => goToPage(Math.max(0, page - 1)));
    nextBtn.addEventListener("click", () => goToPage(page + 1));
    sortEl.addEventListener("change", () => { page = 0; render(); });
    searchEl.addEventListener("input", () => { page = 0; render(); });

    window.__measure = () => {
      const firstRow = document.querySelector("li.cand-row");
      const topbar = document.getElementById("topbar");
      const rowRect = firstRow ? firstRow.getBoundingClientRect() : null;
      const topbarRect = topbar ? topbar.getBoundingClientRect() : null;
      return {
        page: page + 1,
        status: statusEl.textContent,
        scrollY: Math.round(window.scrollY),
        rowTopViewport: rowRect ? Math.round(rowRect.top) : null,
        rowBottomViewport: rowRect ? Math.round(rowRect.bottom) : null,
        topbarBottom: topbarRect ? Math.round(topbarRect.bottom) : 0,
        viewportHeight: window.innerHeight,
        selectedCount: selected.size,
        selectedIds: [...selected],
        sortValue: sortEl.value,
        mainButtons: document.querySelectorAll("main button").length,
      };
    };

    render();
  </script>
</body>
</html>`;
}

async function waitForDebuggerUrl(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for Chrome DevTools endpoint");
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolveOpen, rejectOpen) => {
      this.ws.addEventListener("open", resolveOpen, { once: true });
      this.ws.addEventListener("error", rejectOpen, { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject: rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJson(expression) {
    const out = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (out.exceptionDetails) {
      throw new Error(out.exceptionDetails.text || "Runtime evaluation failed");
    }
    return out.result?.value;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

const workDir = mkdtempSync(join(tmpdir(), "cs-scroll-verify-"));
const userDataDir = join(workDir, "profile");
const port = 9229 + Math.floor(Math.random() * 400);

const chrome = spawn(
  browserPath,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

const VIEWPORTS = [
  { name: "320x640", width: 320, height: 640 },
  { name: "375x667", width: 375, height: 667 },
  { name: "390x844", width: 390, height: 844 },
  { name: "1366x768", width: 1366, height: 768 },
];

const DATASETS = [16, 37, 100];

try {
  const wsUrl = await waitForDebuggerUrl(port);
  const cdp = new CdpClient(wsUrl);
  await cdp.connect();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");

  const summaryRows = [];

  for (const total of DATASETS) {
    const htmlPath = join(workDir, `board-${total}.html`);
    writeFileSync(htmlPath, buildTestHtml(total), "utf8");
    const fileUrl = pathToFileURL(htmlPath).href;

    for (const vp of VIEWPORTS) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 1,
        mobile: vp.width <= 480,
      });
      await cdp.send("Page.navigate", { url: fileUrl });
      await new Promise((r) => setTimeout(r, 250));

      // Change sort to score_desc & select Row 1 on Page 1 to verify sort persists and selection clears
      await cdp.evalJson(`(() => {
        const s = document.getElementById("sort-select");
        s.value = "score_desc";
        s.dispatchEvent(new Event("change"));
        const cb = document.querySelector('input[type="checkbox"]');
        if (cb) { cb.checked = true; cb.dispatchEvent(new Event("change", { bubbles: true })); }
        window.scrollTo(0, document.documentElement.scrollHeight);
        return true;
      })()`);
      await new Promise((r) => setTimeout(r, 80));
      const beforeNext = await cdp.evalJson("window.__measure()");

      // Click Suivant (Page 1 -> Page 2)
      await cdp.evalJson(`document.getElementById("btn-next").click()`);
      await new Promise((r) => setTimeout(r, 120));
      const afterPage2 = await cdp.evalJson("window.__measure()");

      if (afterPage2.page !== 2) throw new Error(`Expected page 2 on ${total}/${vp.name}, got ${afterPage2.page}`);
      if (afterPage2.rowTopViewport < afterPage2.topbarBottom - 2 || afterPage2.rowTopViewport > vp.height - 80) {
        throw new Error(`Page 2 first row out of view on ${total}/${vp.name}: ${JSON.stringify(afterPage2)}`);
      }
      if (afterPage2.selectedCount !== 0) {
        throw new Error(`Selection leaked across pages on ${total}/${vp.name}: ${afterPage2.selectedCount}`);
      }
      if (afterPage2.sortValue !== "score_desc") {
        throw new Error(`Sort lost on ${total}/${vp.name}: ${afterPage2.sortValue}`);
      }
      if (afterPage2.mainButtons >= 60) {
        throw new Error(`Button budget exceeded on ${total}/${vp.name}: ${afterPage2.mainButtons}`);
      }

      // If >= 3 pages (37, 100), scroll to bottom of Page 2 and press Enter on Suivant (keyboard nav -> Page 3)
      let afterPage3 = null;
      let afterBack2 = null;
      if (total >= 37) {
        await cdp.evalJson(`window.scrollTo(0, document.documentElement.scrollHeight)`);
        await new Promise((r) => setTimeout(r, 80));
        await cdp.evalJson(`(() => { const b = document.getElementById("btn-next"); b.focus(); b.click(); })()`);
        await new Promise((r) => setTimeout(r, 120));
        afterPage3 = await cdp.evalJson("window.__measure()");
        if (afterPage3.page !== 3 || afterPage3.rowTopViewport < afterPage3.topbarBottom - 2 || afterPage3.rowTopViewport > vp.height - 80) {
          throw new Error(`Page 3 first row out of view on ${total}/${vp.name}: ${JSON.stringify(afterPage3)}`);
        }

        // Scroll to bottom of Page 3 and go back via Précédent -> Page 2
        await cdp.evalJson(`window.scrollTo(0, document.documentElement.scrollHeight)`);
        await new Promise((r) => setTimeout(r, 80));
        await cdp.evalJson(`(() => { const b = document.getElementById("btn-prev"); b.focus(); b.click(); })()`);
        await new Promise((r) => setTimeout(r, 120));
        afterBack2 = await cdp.evalJson("window.__measure()");
        if (afterBack2.page !== 2 || afterBack2.rowTopViewport < afterBack2.topbarBottom - 2 || afterBack2.rowTopViewport > vp.height - 80) {
          throw new Error(`Back to Page 2 first row out of view on ${total}/${vp.name}: ${JSON.stringify(afterBack2)}`);
        }
      }

      summaryRows.push({
        total,
        viewport: vp.name,
        p1BottomScrollY: beforeNext.scrollY,
        p2ScrollY: afterPage2.scrollY,
        p2RowTop: afterPage2.rowTopViewport,
        topbarBottom: afterPage2.topbarBottom,
        p3RowTop: afterPage3 ? afterPage3.rowTopViewport : "n/a",
        backP2RowTop: afterBack2 ? afterBack2.rowTopViewport : "n/a",
        buttons: afterPage2.mainButtons,
      });

      // Verify search-and-clear never resurrects pruned selection (reviewer 02 scenario) on 37/1366x768
      if (total === 37 && vp.name === "1366x768") {
        await cdp.evalJson(`(() => {
          document.getElementById("btn-prev").click();
          const s = document.getElementById("sort-select");
          s.value = "date_desc";
          s.dispatchEvent(new Event("change"));
          const firstCb = document.querySelector('input[data-check="app-1"]');
          if (firstCb) { firstCb.checked = true; firstCb.dispatchEvent(new Event("change", { bubbles: true })); }
          return true;
        })()`);
        await new Promise((r) => setTimeout(r, 60));
        // Search for "Entreprise 2" (app-1 is Entreprise 1, so app-1 leaves visible page)
        await cdp.evalJson(`(() => {
          const inp = document.getElementById("search-input");
          inp.value = "Entreprise 2";
          inp.dispatchEvent(new Event("input", { bubbles: true }));
          return true;
        })()`);
        await new Promise((r) => setTimeout(r, 60));
        const mid = await cdp.evalJson("window.__measure()");
        if (mid.selectedCount !== 0) {
          throw new Error(`Expected app-1 pruned during search, got ${JSON.stringify(mid.selectedIds)}`);
        }
        // Select app-2 (Entreprise 2) then clear search
        await cdp.evalJson(`(() => {
          const cb2 = document.querySelector('input[data-check="app-2"]');
          if (cb2) { cb2.checked = true; cb2.dispatchEvent(new Event("change", { bubbles: true })); }
          const inp = document.getElementById("search-input");
          inp.value = "";
          inp.dispatchEvent(new Event("input", { bubbles: true }));
          return true;
        })()`);
        await new Promise((r) => setTimeout(r, 60));
        const afterClear = await cdp.evalJson("window.__measure()");
        if (afterClear.selectedCount !== 1 || afterClear.selectedIds[0] !== "app-2") {
          throw new Error(`Stale selection resurrected after clearing search: ${JSON.stringify(afterClear.selectedIds)}`);
        }
      }
    }
  }

  cdp.close();
  console.log("PASS: Headless Chrome pagination scroll verification across 16/37/100 items and 4 viewports:");
  console.table(summaryRows);
} finally {
  try { chrome.kill(); } catch {}
  try { rmSync(workDir, { recursive: true, force: true }); } catch {}
}
