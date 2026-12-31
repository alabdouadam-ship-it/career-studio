const ext = globalThis.browser ?? globalThis.chrome;
const DEFAULT_APP_URL = "https://careerstudio.botsify.app";
const LEGACY_APP_URLS = new Set([
  "https://career-studio-364332242158.europe-west1.run.app",
  "https://careerstudio.boostify.app",
]);
const MAX_OFFER_CHARS = 24000;

function storageGet(keys) {
  return new Promise((resolve) => {
    try {
      const maybePromise = ext.storage.local.get(keys, (res) => resolve(res || {}));
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then((res) => resolve(res || {}), () => resolve({}));
      }
    } catch {
      resolve({});
    }
  });
}

function storageSet(values) {
  try {
    const maybePromise = ext.storage.local.set(values);
    if (maybePromise && typeof maybePromise.catch === "function") {
      maybePromise.catch(() => {});
    }
  } catch { /* ignore storage errors */ }
}

const COPY = {
  fr: {
    brandSub: "Analyse d’adéquation IA",
    urlLabel: "URL de Career Studio",
    titleLabel: "Intitulé du poste",
    companyLabel: "Entreprise",
    offerLabel: "Texte de l’offre détecté",
    analyzeText: "Analyser ici",
    analyzingText: "Analyse en cours…",
    openStudioText: "Ouvrir dans Career Studio (CV & Lettre)",
    tailorText: "Adapter mon CV",
    backText: "Retour",
    loginBtn: "Se connecter",
    notSignedIn: "Non connecté à Career Studio",
    signedInPrefix: "Connecté :",
    checkingAccount: "Vérification du compte…",
    reading: "Lecture de la page en cours…",
    capturedSelection: "Texte sélectionné capturé.",
    capturedPage: "Offre détectée sur la page.",
    cannotRead: "Page non lisible. Collez le texte de l’offre ci-dessous.",
    signInNeeded: "Connectez-vous à Career Studio pour analyser directement ici.",
    analysisDone: "Analyse terminée !",
    strengthsHeading: "✓ Ce qui correspond",
    gapsHeading: "! Écarts à examiner",
    whyHeading: "Pourquoi ce score ?",
    checksHeading: "? Informations à confirmer",
    checksNote: "Ajoutez ces éléments à votre profil (s’ils sont avérés) pour affiner et augmenter votre score.",
    noGapsWithChecksHint: "Aucun écart confirmé : le score reflète uniquement des informations non documentées dans votre profil (voir ci-dessous).",
    recHeading: "Conseil",
    savedReportPrefix: "Dernier rapport sauvegardé :",
    pointsInsufficient: "Solde de points insuffisant pour analyser cette offre.",
    pointsLinkText: "Voir mes points et tarifs",
    req: "Exigé",
    pref: "Souhaité",
    verdictApply: "✓ Recommandé : postulez",
    verdictPrepare: "→ Postulez après préparation",
    verdictNot: "✕ Écarts importants à examiner",
    noStrengths: "Aucun point fort majeur détecté.",
    noGaps: "Aucun écart majeur détecté.",
    chars: "car.",
    pts: "pts",
  },
  en: {
    brandSub: "Instant AI Job Fit",
    urlLabel: "Career Studio URL",
    titleLabel: "Job title",
    companyLabel: "Company",
    offerLabel: "Detected job description",
    analyzeText: "Analyze right here",
    analyzingText: "Analyzing…",
    openStudioText: "Open in Career Studio (CV & Letter)",
    tailorText: "Tailor my CV",
    backText: "Back",
    loginBtn: "Sign in",
    notSignedIn: "Not signed in to Career Studio",
    signedInPrefix: "Signed in:",
    checkingAccount: "Checking account…",
    reading: "Reading current page…",
    capturedSelection: "Selected text captured.",
    capturedPage: "Job offer extracted from page.",
    cannotRead: "Cannot read this page. Paste the job offer below.",
    signInNeeded: "Sign in to Career Studio to analyze right inside this popup.",
    analysisDone: "Analysis complete!",
    strengthsHeading: "✓ What matches",
    gapsHeading: "! Gaps to review",
    whyHeading: "Why this score?",
    checksHeading: "? Information to confirm",
    checksNote: "Add any confirmed details to your profile to refine and improve your score.",
    noGapsWithChecksHint: "No confirmed gaps: this score only reflects details not yet documented in your profile (see below).",
    recHeading: "Recommendation",
    savedReportPrefix: "Last saved report:",
    pointsInsufficient: "Insufficient points to analyze this offer.",
    pointsLinkText: "View my points & pricing",
    req: "Required",
    pref: "Preferred",
    verdictApply: "✓ Recommended: apply",
    verdictPrepare: "→ Prepare then apply",
    verdictNot: "✕ Major gaps to review",
    noStrengths: "No major strengths highlighted.",
    noGaps: "No major gaps detected.",
    chars: "chars",
    pts: "pts",
  },
};

let lang = "fr";
let currentPageUrl = "";
let accountState = { signedIn: false, balance: null, analyzeCost: 10, pointsEnabled: false, email: "" };
let lastSavedAnalysis = null;
let busy = false;

const $ = (id) => document.getElementById(id);

function getBaseUrl() {
  return ($("appUrlInput").value.trim() || DEFAULT_APP_URL).replace(/\/+$/, "");
}

function applyLang() {
  const t = COPY[lang];
  $("langBtn").textContent = lang.toUpperCase();
  $("brandSub").textContent = t.brandSub;
  $("urlLabel").textContent = t.urlLabel;
  $("titleLabel").textContent = t.titleLabel;
  $("companyLabel").textContent = t.companyLabel;
  $("offerLabel").textContent = t.offerLabel;
  $("analyzeText").textContent = busy ? t.analyzingText : t.analyzeText;
  $("openStudioText").textContent = t.openStudioText;
  $("tailorText").textContent = t.tailorText;
  $("backText").textContent = t.backText;
  $("loginBtn").textContent = t.loginBtn;
  $("whyHeading").textContent = t.whyHeading;
  $("strengthsHeading").textContent = t.strengthsHeading;
  $("gapsHeading").textContent = t.gapsHeading;
  $("checksHeading").textContent = t.checksHeading;
  $("checksNote").textContent = t.checksNote;
  $("recHeading").textContent = t.recHeading;
  $("pointsLinkText").textContent = t.pointsLinkText;
  renderAccountBar();
  renderSavedReportBar();
  updateCharCount();
}

function setStatus(message, kind = "") {
  $("statusBanner").textContent = message;
  $("statusBanner").className = "status-banner" + (kind ? " " + kind : "");
}

function renderSavedReportBar() {
  if (!lastSavedAnalysis?.report) {
    $("savedReportBar").hidden = true;
    return;
  }
  const t = COPY[lang];
  const score = lastSavedAnalysis.report.score;
  const label = [lastSavedAnalysis.title, lastSavedAnalysis.company].filter(Boolean).join(" · ") || (lang === "fr" ? "Offre analysée" : "Analyzed offer");
  $("openSavedBtn").textContent = `${t.savedReportPrefix} ${score}/100 — ${label.slice(0, 42)}`;
  $("savedReportBar").hidden = false;
}

function renderAccountBar() {
  const t = COPY[lang];
  if (accountState.signedIn) {
    $("accountText").textContent = `${t.signedInPrefix} ${accountState.email}`;
    $("loginBtn").hidden = true;
    if (accountState.pointsEnabled && accountState.balance !== null) {
      $("pointsPill").textContent = `${accountState.balance} ${t.pts}`;
      $("pointsPill").hidden = false;
      $("costTag").textContent = `${accountState.analyzeCost} ${t.pts}`;
      $("costTag").hidden = false;
    } else {
      $("pointsPill").hidden = true;
      $("costTag").hidden = true;
    }
  } else {
    $("accountText").textContent = t.notSignedIn;
    $("pointsPill").hidden = true;
    $("costTag").hidden = true;
    $("loginBtn").hidden = false;
  }
}

function updateCharCount() {
  const len = $("jobOfferInput").value.trim().length;
  $("charCount").textContent = `${len.toLocaleString()} ${COPY[lang].chars}`;
  $("analyzeBtn").disabled = busy || len < 20;
}

function encodePayload(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function extractJobFromPage() {
  const selection = (window.getSelection && window.getSelection().toString() || "").trim();
  const h1 = document.querySelector("h1")?.innerText?.trim() || "";
  const docTitle = (document.title || "").trim();
  const ogSite = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content")?.trim() || "";
  const companySelectors = [
    '[data-testid="job-header-company-name"]',
    '.job-details-jobs-unified-top-card__company-name',
    '.topcard__org-name-link',
    '[data-company-name="true"]',
    'a[href*="/companies/"]',
    '[itemprop="hiringOrganization"] [itemprop="name"]',
  ];
  let company = "";
  for (const sel of companySelectors) {
    const candidate = document.querySelector(sel)?.innerText?.trim();
    if (candidate && candidate.length > 1 && candidate.length < 100) { company = candidate; break; }
  }
  if (!company && docTitle.includes(" - ")) {
    const parts = docTitle.split(" - ").map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2 && parts[1].length < 80) company = parts[1];
  }
  if (!company && ogSite && !/linkedin|indeed|apec|free-work|welcome to the jungle|workable|bayt|naukrigulf|jobs\.ch|moovijob/i.test(ogSite)) {
    company = ogSite;
  }

  let offer = selection;
  const fromSelection = Boolean(selection && selection.length >= 40);
  if (!fromSelection) {
    const contentSelectors = [
      '.jobs-description__content',
      '.jobs-box__html-content',
      '.show-more-less-html__markup',
      '.description__text',
      '#jobDescriptionText',
      '[data-testid="jobsearch-JobComponent-description"]',
      '[data-testid="job-section-description"]',
      '[data-testid="job-description"]',
      '[data-qa="job-description"]',
      '.details-post',
      '.job-description',
      '.job-desc',
      '.posting-page',
      'main article',
      'article',
      'main',
    ];
    for (const sel of contentSelectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const clone = el.cloneNode(true);
      clone.querySelectorAll('nav,header,footer,aside,script,style,noscript,[role="navigation"],[aria-hidden="true"]').forEach((n) => n.remove());
      const txt = (clone.innerText || clone.textContent || "").trim();
      if (txt.length >= 220) { offer = txt; break; }
    }
    if (!offer || offer.length < 150) {
      const bodyClone = document.body?.cloneNode(true);
      if (bodyClone) {
        bodyClone.querySelectorAll('nav,header,footer,aside,script,style,noscript,[role="navigation"],[aria-hidden="true"]').forEach((n) => n.remove());
        offer = (bodyClone.innerText || bodyClone.textContent || "").trim();
      }
    }
  }
  offer = offer.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return {
    title: (h1 || docTitle.split(/[|–-]/)[0] || "").trim().slice(0, 180),
    company: company.slice(0, 120),
    offer: offer.slice(0, 24000),
    url: window.location.href,
    fromSelection,
  };
}

async function checkAccount() {
  $("accountText").textContent = COPY[lang].checkingAccount;
  try {
    const res = await fetch(`${getBaseUrl()}/api/extension/status`, { credentials: "include" });
    const data = await res.json();
    accountState = {
      signedIn: Boolean(data.signedIn),
      email: data.email || "",
      balance: data.balance ?? null,
      analyzeCost: data.analyzeCost ?? 10,
      pointsEnabled: Boolean(data.pointsEnabled),
    };
  } catch {
    accountState = { signedIn: false, email: "", balance: null, analyzeCost: 10, pointsEnabled: false };
  }
  renderAccountBar();
}

async function scanActiveTab() {
  setStatus(COPY[lang].reading);
  try {
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || /^(chrome|edge|about|moz-extension|chrome-extension|extension|view-source):/i.test(tab.url)) {
      setStatus(COPY[lang].cannotRead, "warn");
      return;
    }
    currentPageUrl = tab.url;
    const results = await ext.scripting.executeScript({ target: { tabId: tab.id }, func: extractJobFromPage });
    const data = results?.[0]?.result;
    if (!data) { setStatus(COPY[lang].cannotRead, "warn"); return; }
    $("jobTitleInput").value = data.title || "";
    $("companyInput").value = data.company || "";
    $("jobOfferInput").value = (data.offer || "").slice(0, MAX_OFFER_CHARS);
    updateCharCount();
    setStatus(data.fromSelection ? COPY[lang].capturedSelection : COPY[lang].capturedPage, "ok");
  } catch {
    setStatus(COPY[lang].cannotRead, "warn");
  }
}

function renderReport(report) {
  const t = COPY[lang];
  const tier = report.score >= 75 ? "good" : report.score >= 50 ? "mid" : "bad";
  $("scoreCard").className = `score-card ${tier}`;
  $("scoreVal").textContent = String(report.score);
  $("verdictBadge").className = `verdict-badge ${tier}`;
  $("verdictBadge").textContent =
    report.verdict === "apply" ? t.verdictApply : report.verdict === "prepare_then_apply" ? t.verdictPrepare : t.verdictNot;
  $("summaryText").textContent = report.summary || "";

  if (report.scoreExplanation) {
    $("whyText").textContent = report.scoreExplanation;
    $("whyBlock").hidden = false;
  } else {
    $("whyBlock").hidden = true;
  }

  const makeTextLi = (text) => {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = text;
    li.appendChild(span);
    return li;
  };

  const strengths = Array.isArray(report.strengths) ? report.strengths.slice(0, 5) : [];
  $("strengthsList").replaceChildren(
    ...(strengths.length
      ? strengths.map((s) => {
          const li = document.createElement("li");
          const strong = document.createElement("strong");
          strong.textContent = String(s.point || "");
          li.appendChild(strong);
          if (s.evidence) {
            const span = document.createElement("span");
            span.textContent = String(s.evidence);
            li.appendChild(span);
          }
          return li;
        })
      : [makeTextLi(t.noStrengths)]),
  );

  const gaps = Array.isArray(report.gaps) ? report.gaps.slice(0, 5) : [];
  const checks = Array.isArray(report.checks) ? report.checks.slice(0, 5) : [];
  const emptyGapText = !gaps.length && report.score < 85 && checks.length ? t.noGapsWithChecksHint : t.noGaps;
  $("gapsList").replaceChildren(
    ...(gaps.length
      ? gaps.map((g) => {
          const li = document.createElement("li");
          const strong = document.createElement("strong");
          const pill = document.createElement("span");
          pill.className = g.importance === "required" ? "pill-req" : "pill-pref";
          pill.textContent = g.importance === "required" ? t.req : t.pref;
          strong.appendChild(pill);
          strong.appendChild(document.createTextNode(String(g.point || "")));
          li.appendChild(strong);
          if (g.advice) {
            const span = document.createElement("span");
            span.textContent = String(g.advice);
            li.appendChild(span);
          }
          return li;
        })
      : [makeTextLi(emptyGapText)]),
  );

  if (checks.length) {
    $("checksList").replaceChildren(
      ...checks.map((c) => {
        const li = document.createElement("li");
        const strong = document.createElement("strong");
        strong.textContent = String(c.point || "");
        li.appendChild(strong);
        if (c.question) {
          const span = document.createElement("span");
          span.textContent = String(c.question);
          li.appendChild(span);
        }
        return li;
      }),
    );
    $("checksBlock").hidden = false;
  } else {
    $("checksList").replaceChildren();
    $("checksBlock").hidden = true;
  }

  if (report.recommendation) {
    $("recText").textContent = report.recommendation;
    $("recBlock").hidden = false;
  } else {
    $("recBlock").hidden = true;
  }

  $("captureView").hidden = true;
  $("resultView").hidden = false;
}

async function openInCareerStudio() {
  const payload = encodePayload({
    title: $("jobTitleInput").value.trim(),
    company: $("companyInput").value.trim(),
    offer: $("jobOfferInput").value.trim().slice(0, MAX_OFFER_CHARS),
    url: currentPageUrl,
  });
  await ext.tabs.create({ url: `${getBaseUrl()}/#ext-offer=${payload}` });
  window.close();
}

async function runLiveAnalysis() {
  if (!accountState.signedIn) {
    setStatus(COPY[lang].signInNeeded, "warn");
    await ext.tabs.create({ url: `${getBaseUrl()}/login` });
    return;
  }
  const offer = $("jobOfferInput").value.trim();
  if (offer.length < 20) return;

  busy = true;
  $("pointsLinkBtn").hidden = true;
  $("analyzeText").textContent = COPY[lang].analyzingText;
  updateCharCount();
  setStatus(COPY[lang].analyzingText);

  try {
    const headers = { "Content-Type": "application/json" };
    if (accountState.pointsEnabled) {
      headers["x-points-operation"] = crypto.randomUUID();
      headers["x-points-price"] = String(accountState.analyzeCost ?? 10);
    }
    const res = await fetch(`${getBaseUrl()}/api/extension/analyze`, {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify({
        jobTitle: $("jobTitleInput").value.trim(),
        company: $("companyInput").value.trim(),
        jobOffer: offer.slice(0, MAX_OFFER_CHARS),
        language: lang,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      if (res.status === 401) {
        accountState.signedIn = false;
        renderAccountBar();
        setStatus(COPY[lang].signInNeeded, "warn");
      } else if (data?.error?.code === "points_insufficient") {
        setStatus(COPY[lang].pointsInsufficient, "warn");
        $("pointsLinkBtn").hidden = false;
      } else {
        setStatus(data?.error?.message || "Analysis failed.", "err");
      }
      return;
    }
    if (typeof data.balance === "number") {
      accountState.balance = data.balance;
      renderAccountBar();
    }
    lastSavedAnalysis = {
      report: data.report,
      title: $("jobTitleInput").value.trim(),
      company: $("companyInput").value.trim(),
      offer: offer.slice(0, MAX_OFFER_CHARS),
      url: currentPageUrl,
      lang,
      savedAt: Date.now(),
    };
    storageSet({ cs_last_analysis: lastSavedAnalysis });
    renderSavedReportBar();
    setStatus(COPY[lang].analysisDone, "ok");
    renderReport(data.report);
  } catch {
    setStatus("Network error contacting Career Studio.", "err");
  } finally {
    busy = false;
    $("analyzeText").textContent = COPY[lang].analyzeText;
    updateCharCount();
  }
}

$("langBtn").addEventListener("click", () => {
  lang = lang === "fr" ? "en" : "fr";
  storageSet({ cs_lang: lang });
  applyLang();
});
$("settingsBtn").addEventListener("click", () => { $("settingsPanel").hidden = !$("settingsPanel").hidden; });
$("loginBtn").addEventListener("click", async () => { await ext.tabs.create({ url: `${getBaseUrl()}/login` }); });
$("appUrlInput").addEventListener("change", () => {
  const val = getBaseUrl();
  $("appUrlInput").value = val;
  storageSet({ cs_app_url: val });
  void checkAccount();
});
document.querySelectorAll(".preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    $("appUrlInput").value = btn.dataset.url;
    storageSet({ cs_app_url: btn.dataset.url });
    void checkAccount();
  });
});
$("jobOfferInput").addEventListener("input", updateCharCount);
$("refreshBtn").addEventListener("click", () => void scanActiveTab());
$("analyzeBtn").addEventListener("click", () => void runLiveAnalysis());
$("openStudioBtn").addEventListener("click", () => void openInCareerStudio());
$("tailorBtn").addEventListener("click", () => void openInCareerStudio());
$("backBtn").addEventListener("click", () => {
  $("resultView").hidden = true;
  $("captureView").hidden = false;
});
$("openSavedBtn").addEventListener("click", () => {
  if (!lastSavedAnalysis?.report) return;
  if (lastSavedAnalysis.title) $("jobTitleInput").value = lastSavedAnalysis.title;
  if (lastSavedAnalysis.company) $("companyInput").value = lastSavedAnalysis.company;
  if (lastSavedAnalysis.offer) $("jobOfferInput").value = lastSavedAnalysis.offer;
  updateCharCount();
  renderReport(lastSavedAnalysis.report);
});
$("clearSavedBtn").addEventListener("click", () => {
  lastSavedAnalysis = null;
  storageSet({ cs_last_analysis: null });
  renderSavedReportBar();
});
$("pointsLinkBtn").addEventListener("click", async () => {
  await ext.tabs.create({ url: `${getBaseUrl()}/points` });
});

void storageGet(["cs_lang", "cs_app_url", "cs_last_analysis"]).then((stored) => {
  lang = stored.cs_lang === "en" ? "en" : (navigator.language?.toLowerCase().startsWith("en") ? "en" : "fr");
  const savedUrl = typeof stored.cs_app_url === "string" ? stored.cs_app_url.trim().replace(/\/+$/, "") : "";
  const resolvedUrl = !savedUrl || LEGACY_APP_URLS.has(savedUrl) ? DEFAULT_APP_URL : savedUrl;
  if (savedUrl && LEGACY_APP_URLS.has(savedUrl)) {
    storageSet({ cs_app_url: DEFAULT_APP_URL });
  }
  $("appUrlInput").value = resolvedUrl;
  lastSavedAnalysis = stored.cs_last_analysis || null;
  applyLang();
  void checkAccount();
  void scanActiveTab();
});
