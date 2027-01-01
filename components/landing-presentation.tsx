"use client";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import {
  ArrowRight,
  FileText,
  Send,
  Link2,
  CalendarDays,
  Check,
  ShieldCheck,
  Mic,
  Target,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  XCircle,
  Puzzle,
  MessageSquare,
  ExternalLink,
  Minus,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { usePreferences } from "./preferences";
import type { PublicLaunchPromo } from "@/lib/points/launch-promo-shared";
import { packFreeVoiceMinutes, packValueSummary } from "@/lib/points/catalog";
import {
  effectivePackPrice,
  effectivePackValidityDays,
  formatUsdCents,
  packDisplayName,
  packPromoLabel,
  type PointPack,
} from "@/lib/points/packs-shared";
import { EDGE_STORE_URL, extensionAvailabilitySentence } from "@/lib/extensions";

export function LandingPresentation({
  registrationOpen = false,
  launchPromo,
  packs = [],
  fullCycleCost = 40,
}: {
  registrationOpen?: boolean;
  launchPromo?: PublicLaunchPromo;
  packs?: PointPack[];
  fullCycleCost?: number;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const [active, setActive] = useState(0);
  const [demoCase, setDemoCase] = useState<"match" | "business" | "mismatch">("match");
  const [lightboxShot, setLightboxShot] = useState<{ src: string; badge: string; title: string; caption: string } | null>(null);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);
  const matchTabRef = useRef<HTMLButtonElement | null>(null);
  const businessTabRef = useRef<HTMLButtonElement | null>(null);
  const mismatchTabRef = useRef<HTMLButtonElement | null>(null);
  const lightboxTriggerRef = useRef<HTMLButtonElement | null>(null);
  const tr = (a: string, b: string) => (fr ? a : b);

  function closeLightbox() {
    setLightboxShot(null);
    setLightboxZoomed(false);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => lightboxTriggerRef.current?.focus());
    } else {
      lightboxTriggerRef.current?.focus();
    }
  }

  useEffect(() => {
    if (!lightboxShot) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeLightbox();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxShot]);

  function handleDemoTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const order: Array<"match" | "business" | "mismatch"> = ["match", "business", "mismatch"];
    const refs = { match: matchTabRef, business: businessTabRef, mismatch: mismatchTabRef };
    const idx = order.indexOf(demoCase);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = order[(idx + 1) % order.length];
      setDemoCase(next);
      refs[next].current?.focus();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const next = order[(idx - 1 + order.length) % order.length];
      setDemoCase(next);
      refs[next].current?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      setDemoCase("match");
      matchTabRef.current?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      setDemoCase("mismatch");
      mismatchTabRef.current?.focus();
    }
  }

  const features = [
    {
      icon: Target,
      label: tr("Adéquation IA", "AI Fit Score"),
      title: tr(
        "Sachez avant de postuler si l’offre vous correspond vraiment.",
        "Know before applying whether a role truly fits you.",
      ),
      text: tr(
        "Collez une offre d’emploi ou capturez-la en 1 clic : Career Studio compare objectivement votre parcours réel aux prérequis exigés, signale les vrais écarts sans jamais inventer de compétences, et vous recommande de postuler — ou de passer votre tour.",
        "Paste any job description or capture it in 1 click: Career Studio objectively compares your real background against required criteria, flags genuine gaps without ever fabricating skills, and advises whether to apply—or skip.",
      ),
    },
    {
      icon: FileText,
      label: tr("CV & Lettre ATS", "ATS CV & Letter"),
      title: tr(
        "Votre parcours. La bonne version pour chaque poste.",
        "Your experience. The right version for each role.",
      ),
      text: tr(
        "Préparez un CV personnalisé (Standard ou ATS), une lettre de motivation ou les deux. Relisez, ajustez chaque phrase, puis exportez gratuitement en PDF propre ou Word (.docx).",
        "Prepare a tailored CV (Standard or ATS), a cover letter, or both. Review, refine every line, then export for free as a clean PDF or Word (.docx).",
      ),
    },
    {
      icon: MessageSquare,
      label: tr("Préparation entretien", "Interview Prep"),
      title: tr(
        "Préparez vos entretiens sur vos vraies forces et vos écarts.",
        "Prepare interviews around your real strengths and gaps.",
      ),
      text: tr(
        "Recevez une fiche complète basée sur le poste et votre profil : pitch de présentation, questions probables avec méthode STAR, stratégie honnête sur les points manquants et questions pertinentes à poser au recruteur.",
        "Get a complete study sheet grounded in the role and your profile: suggested pitch, likely questions with STAR guidance, honest strategies for gaps, and sharp questions to ask the recruiter.",
      ),
    },
    {
      icon: Puzzle,
      label: tr("Extension navigateur", "Browser Extension"),
      title: tr(
        "Capturez et analysez une offre directement depuis votre navigateur.",
        "Capture and score any job offer right from your browser.",
      ),
      text: tr(
        `Plus besoin de copier-coller : cliquez sur l’extension Career Studio depuis n’importe quelle page d’offre pour obtenir votre score d’adéquation instantané et lancer votre CV ciblé. ${extensionAvailabilitySentence("fr")}`,
        `No more copy-pasting: click the Career Studio extension on any job posting to get your instant fit score and launch a tailored CV. ${extensionAvailabilitySentence("en")}`,
      ),
    },
    {
      icon: Send,
      label: tr("Suivi & Calendrier", "Tracker & Calendar"),
      title: tr(
        "Suivez chaque candidature et planifiez vos échanges.",
        "Track every application and schedule your interviews.",
      ),
      text: tr(
        "Retrouvez vos analyses, vos documents, vos relances et vos créneaux de disponibilité réservables dans un seul espace clair.",
        "Keep your match reports, tailored documents, follow-ups, and bookable availability slots organized in one clear workspace.",
      ),
    },
    {
      icon: Link2,
      label: tr("Profil partagé", "Shared Profile"),
      title: tr(
        "Un lien professionnel révocable pour présenter l’essentiel.",
        "One revocable professional link to showcase what matters.",
      ),
      text: tr(
        "Votre espace reste privé par défaut. Choisissez les expériences et coordonnées visibles, prévisualisez votre vitrine publique et révoquez le lien à tout moment.",
        "Your workspace stays private by default. Choose visible experiences and contact details, preview your public showcase, and revoke the link anytime.",
      ),
    },
  ];

  const showcaseShots = [
    {
      src: "/showcase/capture.png",
      badge: tr("1 · Capture navigateur", "1 · Browser capture"),
      title: tr("Capture d’offre en 1 clic", "1-click job offer capture"),
      caption: tr(
        "L’extension extrait l’offre directement depuis l’onglet actif sans suivi en arrière-plan.",
        "The extension extracts the job right from your active tab with zero background tracking.",
      ),
    },
    {
      src: "/showcase/report.png",
      badge: tr("2 · Score honnête", "2 · Honest score"),
      title: tr("Analyse d’adéquation transparente", "Transparent fit analysis"),
      caption: tr(
        "Score /100, points forts prouvés, écarts exigés vs souhaités et vérifications à confirmer.",
        "Score /100, verified strengths, required vs. nice-to-have gaps, and facts to confirm.",
      ),
    },
    {
      src: "/showcase/workspace.png",
      badge: tr("3 · Espace complet", "3 · Full workspace"),
      title: tr("CV ATS, lettre, entretien et suivi", "ATS CV, letter, interview & tracker"),
      caption: tr(
        "Générez vos documents fidèles à vos faits, exportez en PDF/Word et suivez vos candidatures.",
        "Generate truthful documents, export to PDF/Word, and track every application in one place.",
      ),
    },
  ];

  const comparisonRows: Array<{
    criterion: string;
    careerStudio: string;
    generic: string;
  }> = [
    {
      criterion: tr("Fiabilité & honnêteté", "Honesty & accuracy"),
      careerStudio: tr(
        "IA honnête : n’invente jamais de compétences ni de chiffres, signale les écarts.",
        "Honest AI: never fabricates skills or metrics, flags real gaps.",
      ),
      generic: tr(
        "Tend à embellir ou inventer des expériences pour faire plaisir.",
        "Often hallucinates or inflates skills to match the prompt.",
      ),
    },
    {
      criterion: tr("Profil structuré réutilisable", "Reusable structured profile"),
      careerStudio: tr(
        "Import CV PDF/Word, PDF LinkedIn ou dictée vocale (2 h offertes) réutilisé partout.",
        "Import PDF/Word CV, LinkedIn PDF, or voice dictation (2 free hours) reused everywhere.",
      ),
      generic: tr(
        "Copier-coller manuel de votre CV et contexte à chaque nouvelle discussion.",
        "Manual copy-pasting of your CV and background in every new chat.",
      ),
    },
    {
      criterion: tr("Capture d’offre en 1 clic", "1-click offer capture"),
      careerStudio: tr(
        "Extension navigateur dédiée + score objectif /100 avant de postuler.",
        "Dedicated browser extension + objective /100 fit score before applying.",
      ),
      generic: tr(
        "Copier-coller manuel et avis générique sans grille d’écarts.",
        "Manual copy-paste and generic feedback with no structured gap check.",
      ),
    },
    {
      criterion: tr("Export CV & Lettre ATS", "ATS CV & Letter export"),
      careerStudio: tr(
        "Export illimité et gratuit en PDF & Word (.docx) prêt pour les recruteurs.",
        "Unlimited free PDF & Word (.docx) exports ready for recruiters.",
      ),
      generic: tr(
        "Texte brut à copier, reformater et mettre en page soi-même.",
        "Plain text you have to copy, format, and lay out manually.",
      ),
    },
    {
      criterion: tr("Préparation d’entretien", "Interview preparation"),
      careerStudio: tr(
        "Questions STAR ciblées sur vos vraies preuves et les écarts du poste.",
        "STAR questions grounded in your real evidence and the role's gaps.",
      ),
      generic: tr(
        "Questions générales déconnectées de votre parcours vérifié.",
        "Generic interview questions disconnected from your verified history.",
      ),
    },
    {
      criterion: tr("Suivi, calendrier & RGPD", "Tracker, calendar & GDPR"),
      careerStudio: tr(
        "Suivi complet, vitrine révocable, calendrier et données hébergées en Europe.",
        "Full tracker, revocable showcase, booking calendar, EU-hosted GDPR data.",
      ),
      generic: tr(
        "Aucun suivi de candidatures, ni vitrine, ni gestion de rendez-vous.",
        "No application tracker, no public showcase, no interview scheduling.",
      ),
    },
  ];

  const isGoodFit = demoCase !== "mismatch";
  const defaultPurchasedDays = launchPromo?.purchasedValidityDays ?? 365;
  const welcomeDays = launchPromo?.validityDays ?? 90;
  const welcomePts = launchPromo?.active ? launchPromo.promoWelcome : (launchPromo?.standardWelcome ?? 30);
  const approxWelcomeApps = Math.max(1, Math.floor(welcomePts / Math.max(1, fullCycleCost)));

  return (
    <>
      <header className="landing-hero">
        <div>
          <span className="landing-eyebrow">
            <Sparkles size={13} aria-hidden="true" />{" "}
            {tr("IA honnête · Zéro compétence inventée", "Honest AI · Zero fabricated skills")}
          </span>
          <h1>
            {tr("Un CV et une lettre adaptés à chaque offre.", "A CV and cover letter tailored to every offer.")}{" "}
            <em>{tr("Sans rien inventer.", "Nothing invented.")}</em>
          </h1>
          <p>
            {tr(
              "Collez une offre, obtenez votre score d’adéquation honnête et un CV ATS prêt à envoyer en quelques minutes. Export PDF et Word illimité et gratuit.",
              "Paste a job ad, get an honest fit score, and generate an ATS-ready CV in minutes. Unlimited free PDF & Word export.",
            )}
          </p>
          <div className="landing-promo-banner" role="note">
            <Sparkles size={15} aria-hidden="true" />
            <span>
              {launchPromo?.active
                ? tr(
                    `≈ ${approxWelcomeApps} candidature${approxWelcomeApps > 1 ? "s" : ""} complète${approxWelcomeApps > 1 ? "s" : ""} offerte${approxWelcomeApps > 1 ? "s" : ""} (${welcomePts} pts + 2 h d’audio) · Offre de lancement (${launchPromo.promoLimit} premiers inscrits).`,
                    `≈ ${approxWelcomeApps} complete application${approxWelcomeApps > 1 ? "s" : ""} free (${welcomePts} pts + 2 h voice) · Launch offer (first ${launchPromo.promoLimit} members).`,
                  )
                : tr(
                    `${welcomePts} points offerts pour tester l’IA (+ 2 h d’audio) · Création du profil et export PDF/Word toujours gratuits.`,
                    `${welcomePts} free points to try AI (+ 2 h free voice) · Profile building and PDF/Word export always free.`,
                  )}
            </span>
          </div>
          <div className="landing-cta">
            <a className="button button-primary" href={registrationOpen ? "#connexion" : "#invitation"}>
              {registrationOpen ? tr("Créer mon CV gratuitement", "Create my CV for free") : tr("Demander une invitation", "Request an invitation")}
              <ArrowRight size={18} />
            </a>
            {registrationOpen && (
              <a className="button button-outline" href="#connexion">
                {tr("Se connecter", "Sign in")}
              </a>
            )}
            <a href="#tarifs">{tr("Voir les tarifs", "See pricing")}</a>
            <a href="#apercu">{tr("Voir l’interface", "See the app")} ↓</a>
          </div>
          <small>
            {registrationOpen
              ? tr("Gratuit pour commencer · Sans abonnement · Export PDF & Word illimité · Données en Europe (RGPD)", "Free to start · No subscription · Unlimited PDF & Word export · EU-hosted data (GDPR)")
              : tr("Accès privé sur invitation · Export PDF & Word illimité · Données en Europe (RGPD)", "Private access by invitation · Unlimited PDF & Word export · EU-hosted data (GDPR)")}
          </small>
        </div>

        {/* Interactive Fit-Score Showcase */}
        <div className="landing-hero-preview">
          <div className="landing-preview-bar">
            <span className="landing-dots">● ● ●</span>
            <span>Career Studio · {tr("Analyse d’adéquation", "Fit Analysis")}</span>
            <span>{tr("Démo interactive", "Interactive demo")}</span>
          </div>

          <div className="landing-mini-workspace">
            <div className="landing-demo-switch" role="tablist" aria-label={tr("Choisir un exemple d’analyse", "Choose an analysis example")}>
              <button
                ref={matchTabRef}
                id="demo-tab-match"
                type="button"
                role="tab"
                aria-selected={demoCase === "match"}
                aria-controls="demo-fit-panel"
                tabIndex={demoCase === "match" ? 0 : -1}
                className={demoCase === "match" ? "is-active is-good" : ""}
                onClick={() => setDemoCase("match")}
                onKeyDown={handleDemoTabKeyDown}
              >
                <CheckCircle2 size={14} aria-hidden="true" />
                {tr("Tech (84/100)", "Tech (84/100)")}
              </button>
              <button
                ref={businessTabRef}
                id="demo-tab-business"
                type="button"
                role="tab"
                aria-selected={demoCase === "business"}
                aria-controls="demo-fit-panel"
                tabIndex={demoCase === "business" ? 0 : -1}
                className={demoCase === "business" ? "is-active is-good" : ""}
                onClick={() => setDemoCase("business")}
                onKeyDown={handleDemoTabKeyDown}
              >
                <CheckCircle2 size={14} aria-hidden="true" />
                {tr("Commercial / Gestion (86/100)", "Sales / Ops (86/100)")}
              </button>
              <button
                ref={mismatchTabRef}
                id="demo-tab-mismatch"
                type="button"
                role="tab"
                aria-selected={demoCase === "mismatch"}
                aria-controls="demo-fit-panel"
                tabIndex={demoCase === "mismatch" ? 0 : -1}
                className={demoCase === "mismatch" ? "is-active is-bad" : ""}
                onClick={() => setDemoCase("mismatch")}
                onKeyDown={handleDemoTabKeyDown}
              >
                <XCircle size={14} aria-hidden="true" />
                {tr("Hors-sujet (15/100)", "Mismatch (15/100)")}
              </button>
            </div>

            <div
              id="demo-fit-panel"
              role="tabpanel"
              aria-labelledby={
                demoCase === "match"
                  ? "demo-tab-match"
                  : demoCase === "business"
                    ? "demo-tab-business"
                    : "demo-tab-mismatch"
              }
              className={`landing-fit-card ${isGoodFit ? "fit-good" : "fit-bad"}`}
            >
              <div className="landing-fit-top">
                <div className="landing-fit-score">
                  <strong>{demoCase === "match" ? "84" : demoCase === "business" ? "86" : "15"}</strong>
                  <span>/100</span>
                </div>
                <div>
                  <span className={`landing-fit-badge ${isGoodFit ? "badge-good" : "badge-bad"}`}>
                    {isGoodFit
                      ? tr("✓ Recommandé : postulez", "✓ Recommended: apply")
                      : tr("✕ Écarts majeurs détectés", "✕ Major gaps detected")}
                  </span>
                  <p className="landing-fit-role">
                    {demoCase === "match"
                      ? tr("Engineering Manager / Tech Lead IA", "Engineering Manager / AI Tech Lead")
                      : demoCase === "business"
                        ? tr("Responsable Commercial / Chef de projet B2B", "B2B Sales / Operations Manager")
                        : tr("Lead Portfolio Manager (Private Equity)", "Lead Portfolio Manager (Private Equity)")}
                  </p>
                </div>
              </div>

              <div className="landing-fit-cols">
                <div className="landing-fit-box">
                  <strong>
                    <Check size={13} aria-hidden="true" /> {tr("Ce qui correspond", "What matches")}
                  </strong>
                  <ul>
                    {demoCase === "match" ? (
                      <>
                        <li>{tr("10+ ans d’ingénierie & encadrement", "10+ yrs engineering & team leadership")}</li>
                        <li>{tr("Architectures distribuées & RAG", "Distributed systems & RAG")}</li>
                      </>
                    ) : demoCase === "business" ? (
                      <>
                        <li>{tr("6 ans de gestion de portefeuille clients B2B", "6 yrs managing B2B key accounts")}</li>
                        <li>{tr("Animation d’équipe & suivi CRM HubSpot", "Team leadership & HubSpot CRM")}</li>
                      </>
                    ) : (
                      <>
                        <li>{tr("Formation d’ingénieur Bac+5", "Master’s in Engineering")}</li>
                        <li>{tr("Compréhension technique de l’IA", "Technical AI background")}</li>
                      </>
                    )}
                  </ul>
                </div>

                <div className="landing-fit-box">
                  <strong>
                    <AlertTriangle size={13} aria-hidden="true" /> {tr("Écarts à examiner", "Gaps to review")}
                  </strong>
                  <ul>
                    {demoCase === "match" ? (
                      <li>
                        <span className="gap-pill soft">{tr("Souhaité", "Nice to have")}</span>{" "}
                        {tr("Cassandra (compensé par MongoDB/Kafka)", "Cassandra (offset by MongoDB/Kafka)")}
                      </li>
                    ) : demoCase === "business" ? (
                      <li>
                        <span className="gap-pill soft">{tr("À confirmer", "To confirm")}</span>{" "}
                        {tr("Montant du CA géré (question posée, rien inventé)", "Managed revenue figure (asked, never invented)")}
                      </li>
                    ) : (
                      <li>
                        <span className="gap-pill hard">{tr("Exigé", "Required")}</span>{" "}
                        {tr("15 ans Private Equity, EBITDA, WACC", "15 yrs Private Equity, EBITDA, WACC")}
                      </li>
                    )}
                  </ul>
                </div>
              </div>

              <div className="landing-ready">
                {isGoodFit ? (
                  <>
                    <Check size={15} aria-hidden="true" />
                    {tr("Prêt pour générer un CV ATS et une lettre sur mesure", "Ready to generate a tailored ATS CV & cover letter")}
                  </>
                ) : (
                  <>
                    <ShieldCheck size={15} aria-hidden="true" />
                    {tr("Gain de temps : l’IA vous évite les candidatures inutiles", "Time saved: honest AI helps you skip poor-fit roles")}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Honest AI Before/After Proof */}
      <section className="landing-proof-strip" aria-label={tr("Exemple avant et après sans invention", "Before and after honest AI example")}>
        <div className="landing-proof-head">
          <span className="landing-eyebrow">
            <ShieldCheck size={13} aria-hidden="true" />{" "}
            {tr("ChatGPT embellit. Nous, on vérifie.", "ChatGPT embellishes. We verify.")}
          </span>
          <p>{tr("Voici comment l’IA reformule une expérience réelle pour l’offre — et vous interroge au lieu d’inventer des chiffres.", "Here is how AI adapts a real experience to the offer—and asks you instead of inventing numbers.")}</p>
        </div>
        <div className="landing-proof-grid">
          <div className="landing-proof-card is-before">
            <strong>{tr("Avant · Votre profil brut", "Before · Your raw profile")}</strong>
            <p>{tr("« Gestion d’une équipe et suivi des clients clés. »", "“Managed a team and followed up with key clients.”")}</p>
          </div>
          <div className="landing-proof-card is-after">
            <strong>{tr("Après · Adapté à l’offre (0 invention)", "After · Tailored to the offer (0 invention)")}</strong>
            <p>
              {tr(
                "« Encadrement d’une équipe et fidélisation d’un portefeuille de comptes clés. »",
                "“Led a team and retained a portfolio of key client accounts.”",
              )}
            </p>
            <span className="landing-proof-confirm">
              <AlertTriangle size={13} aria-hidden="true" />{" "}
              {tr("[À confirmer : taille de l’équipe et CA géré]", "[To confirm: team size and managed revenue]")}
            </span>
          </div>
        </div>
      </section>

      {/* Feature Tour (6 focused tools) */}
      <section className="landing-section" id="decouvrir">
        <div className="landing-section-heading">
          <span className="landing-eyebrow">{tr("Plateforme tout-en-un", "All-in-one platform")}</span>
          <h2>{tr("Six outils réunis pour candidater plus intelligemment.", "Six focused tools for a smarter job search.")}</h2>
          <p>{tr("Choisissez une fonctionnalité pour voir comment elle vous aide concrètement.", "Pick a feature to see how it supports your job search.")}</p>
        </div>

        <div className="landing-feature-buttons landing-feature-buttons-6" role="group" aria-label={tr("Exemples de fonctionnalités", "Feature examples")}>
          {features.map(({ icon: Icon, label }, i) => (
            <button key={i} type="button" aria-pressed={i === active} aria-controls="landing-example" onClick={() => setActive(i)}>
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="landing-feature-panel" id="landing-example">
          <div>
            <span className="landing-step" aria-hidden="true">0{active + 1}</span>
            <h3>{features[active].title}</h3>
            <p>{features[active].text}</p>
            {active === 3 ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center", marginTop: 18 }}>
                <a href={EDGE_STORE_URL} target="_blank" rel="noopener noreferrer" style={{ marginTop: 0 }}>
                  {tr("Installer sur Microsoft Edge", "Install on Microsoft Edge")} <ExternalLink size={15} />
                </a>
                <a href={registrationOpen ? "#connexion" : "#invitation"} style={{ marginTop: 0 }}>
                  {registrationOpen ? tr("Créer mon compte", "Create my account") : tr("Demander un accès", "Request access")} <ArrowRight size={15} />
                </a>
              </div>
            ) : (
              <a href={registrationOpen ? "#connexion" : "#invitation"}>
                {registrationOpen ? tr("Créer mon CV gratuitement", "Create my CV for free") : tr("Demander un accès", "Request access")} <ArrowRight size={16} />
              </a>
            )}
          </div>

          <div className="landing-example">
            <span className="landing-example-caption">{tr("Aperçu illustratif · données fictives", "Illustrative preview · fictional data")}</span>
            {active === 0 && (
              <>
                <div className="landing-flow">
                  <span>{tr("Votre profil réel", "Your real profile")}</span>
                  <span>+</span>
                  <span>{tr("Offre collée", "Pasted job")}</span>
                  <ArrowRight size={18} />
                </div>
                <div className="landing-output">
                  <Target />
                  <div>
                    <strong>{tr("Score objectif + Écarts exigés vs souhaités", "Objective score + Required vs nice-to-have gaps")}</strong>
                    <p>{tr("L’IA vous pose des questions de confirmation au lieu d’inventer.", "AI asks confirmation questions instead of fabricating.")}</p>
                  </div>
                </div>
                <div className="landing-skill-row">
                  <span>{tr("Score /100", "Score /100")}</span>
                  <span>{tr("Points forts", "Matches")}</span>
                  <span>{tr("Écarts honnêtes", "Honest gaps")}</span>
                </div>
              </>
            )}
            {active === 1 && (
              <>
                <div className="landing-flow">
                  <span>{tr("Mon profil", "My profile")}</span>
                  <span>+</span>
                  <span>{tr("Une offre", "A job")}</span>
                  <ArrowRight size={18} />
                </div>
                <div className="landing-output">
                  <FileText />
                  <div>
                    <strong>{tr("CV et/ou lettre de motivation personnalisés", "Tailored CV and/or cover letter")}</strong>
                    <p>{tr("Vous gardez la main sur chaque formulation.", "You stay in control of every sentence.")}</p>
                  </div>
                </div>
                <div className="landing-skill-row">
                  <span>PDF</span>
                  <span>Word (.docx)</span>
                  <span>{tr("Mode ATS", "ATS Mode")}</span>
                </div>
              </>
            )}
            {active === 2 && (
              <>
                <div className="landing-flow">
                  <span>{tr("Analyse d’offre", "Fit report")}</span>
                  <span>+</span>
                  <span>{tr("Vos preuves", "Your facts")}</span>
                  <ArrowRight size={18} />
                </div>
                <div className="landing-output">
                  <MessageSquare />
                  <div>
                    <strong>{tr("Pitch 60–90 s + Questions STAR + Réponses aux écarts", "60–90s Pitch + STAR Questions + Gap Strategies")}</strong>
                    <p>{tr("Abordez les points délicats avec honnêteté et assurance.", "Address tough questions honestly and confidently.")}</p>
                  </div>
                </div>
                <div className="landing-skill-row">
                  <span>{tr("Méthode STAR", "STAR Method")}</span>
                  <span>{tr("Questions recruteur", "Ask recruiter")}</span>
                  <span>{tr("Zéro blabla", "Zero fluff")}</span>
                </div>
              </>
            )}
            {active === 3 && (
              <>
                <div className="landing-flow">
                  <span>{tr("Page d’offre", "Job page")}</span>
                  <ArrowRight size={18} />
                  <span>{tr("1 clic", "1 click")}</span>
                  <ArrowRight size={18} />
                  <span>{tr("Score & CV", "Score & CV")}</span>
                </div>
                <div className="landing-output">
                  <Puzzle />
                  <div>
                    <strong>{tr("Extension officielle Career Studio", "Official Career Studio Extension")}</strong>
                    <p>{tr("Lit l’onglet uniquement lorsque vous cliquez. Zéro suivi en arrière-plan.", "Reads the active tab only on click. Zero background tracking.")}</p>
                  </div>
                </div>
                <div className="landing-skill-row">
                  <span>Microsoft Edge ✓</span>
                  <span>Chrome ({tr("bientôt", "soon")})</span>
                  <span>Firefox ({tr("bientôt", "soon")})</span>
                </div>
              </>
            )}
            {active === 4 && (
              <div className="landing-board">
                {[tr("À envoyer", "To send"), tr("Envoyée", "Sent"), tr("Entretien", "Interview")].map((label, i) => (
                  <div key={label}>
                    <strong>{label}</strong>
                    <article>
                      <span>{["Studio Nord", "Atelier Horizon", "Équipe Nova"][i]}</span>
                      <small>{[tr("CV à relire", "Review CV"), tr("Relance à prévoir", "Plan follow-up"), tr("Créneau confirmé", "Slot booked")][i]}</small>
                    </article>
                  </div>
                ))}
              </div>
            )}
            {active === 5 && (
              <div className="landing-profile-demo">
                <span className="landing-avatar">AL</span>
                <h4>{tr("La vitrine d’Alex", "Alex’s professional profile")}</h4>
                <p>{tr("Une sélection de son parcours, accessible par lien révocable.", "A selection of experience, accessible by revocable link.")}</p>
                {[tr("Expériences choisies", "Selected experience"), tr("Compétences mises en valeur", "Highlighted skills"), tr("Prise de rendez-vous intégrée", "Built-in interview booking")].map((x) => (
                  <div key={x}>
                    <Check size={16} />
                    {x}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Real Product Screenshots Gallery */}
      <section className="landing-section" id="apercu">
        <div className="landing-section-heading">
          <span className="landing-eyebrow">{tr("Aperçu réel", "Real product preview")}</span>
          <h2>{tr("Découvrez l’interface avant de créer votre compte.", "See the workspace before creating your account.")}</h2>
          <p>{tr("De la capture d’une offre jusqu’au CV finalisé et à la préparation d’entretien.", "From capturing a job offer to exporting your tailored CV and preparing interviews.")}</p>
        </div>
        <div className="landing-shots-grid">
          {showcaseShots.map((shot) => (
            <figure className="landing-shot-card" key={shot.src}>
              <button
                type="button"
                className="landing-shot-trigger"
                aria-label={tr(`Agrandir l’aperçu : ${shot.title}`, `Enlarge preview: ${shot.title}`)}
                onClick={(event) => {
                  lightboxTriggerRef.current = event.currentTarget;
                  setLightboxZoomed(false);
                  setLightboxShot(shot);
                }}
              >
                <div className="landing-shot-frame">
                  <img src={shot.src} alt={shot.title} loading="lazy" decoding="async" />
                  <span className="landing-shot-zoom" aria-hidden="true">
                    <ZoomIn size={15} />
                    {tr("Agrandir", "Zoom")}
                  </span>
                </div>
              </button>
              <figcaption>
                <span className="landing-shot-badge">{shot.badge}</span>
                <h3>{shot.title}</h3>
                <p>{shot.caption}</p>
              </figcaption>
            </figure>
          ))}
        </div>
        {lightboxShot && (
          <div
            className="landing-lightbox-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={lightboxShot.title}
            onClick={(event) => {
              if (event.target === event.currentTarget) closeLightbox();
            }}
          >
            <div className="landing-lightbox-dialog">
              <div className="landing-lightbox-head">
                <div>
                  <span className="landing-shot-badge">{lightboxShot.badge}</span>
                  <h3>{lightboxShot.title}</h3>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
                  <button
                    type="button"
                    className="button button-outline small-button"
                    aria-pressed={lightboxZoomed}
                    onClick={() => setLightboxZoomed((z) => !z)}
                  >
                    {lightboxZoomed ? <ZoomOut size={15} aria-hidden="true" /> : <ZoomIn size={15} aria-hidden="true" />}
                    {lightboxZoomed ? tr("Ajuster", "Fit") : "165%"}
                  </button>
                  <button
                    type="button"
                    className="button button-outline small-button landing-lightbox-close"
                    onClick={closeLightbox}
                    aria-label={tr("Fermer l’aperçu", "Close preview")}
                    autoFocus
                  >
                    <X size={16} aria-hidden="true" />
                    {tr("Fermer", "Close")}
                  </button>
                </div>
              </div>
              <div className={"landing-lightbox-media" + (lightboxZoomed ? " is-zoomed" : "")}>
                <img src={lightboxShot.src} alt={lightboxShot.title} />
              </div>
              <p className="landing-lightbox-caption">{lightboxShot.caption}</p>
            </div>
          </div>
        )}
      </section>

      {/* Comparison: Career Studio vs Generic ChatGPT */}
      <section className="landing-section" id="comparatif">
        <div className="landing-section-heading">
          <span className="landing-eyebrow">{tr("Pourquoi Career Studio ?", "Why Career Studio?")}</span>
          <h2>{tr("Bien plus qu’un simple prompt sur ChatGPT.", "Built for real job searches, not generic chat prompts.")}</h2>
          <p>{tr("Un assistant de carrière structuré qui connaît votre parcours réel et protège votre crédibilité.", "A structured career workspace grounded in your real history that protects your credibility.")}</p>
        </div>

        <div className="landing-compare" role="table" aria-label={tr("Comparatif Career Studio vs ChatGPT", "Comparison Career Studio vs ChatGPT")}>
          <div className="landing-compare-row landing-compare-head" role="row">
            <div role="columnheader">{tr("Critère", "Criteria")}</div>
            <div role="columnheader" className="is-cs">Career Studio</div>
            <div role="columnheader">{tr("ChatGPT / outils génériques", "Generic ChatGPT / prompts")}</div>
          </div>
          {comparisonRows.map((row) => (
            <div className="landing-compare-row" role="row" key={row.criterion}>
              <div role="cell" className="landing-compare-label">{row.criterion}</div>
              <div role="cell" className="landing-compare-cs">
                <CheckCircle2 size={16} aria-hidden="true" />
                <span>{row.careerStudio}</span>
              </div>
              <div role="cell" className="landing-compare-other">
                <Minus size={16} aria-hidden="true" />
                <span>{row.generic}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Transparent Pricing & Live Packs */}
      <section className="landing-section" id="tarifs">
        <div className="landing-section-heading">
          <span className="landing-eyebrow">{tr("Tarifs transparents", "Transparent pricing")}</span>
          <h2>{tr("Payez uniquement ce que vous utilisez. Sans abonnement.", "Pay only for what you use. No subscription.")}</h2>
          <p>
            {tr(
              `Points de bienvenue valables ${welcomeDays} jours + 2 h d’audio offertes sans expiration. Chaque pack acheté est valable ${defaultPurchasedDays} jours par défaut et chaque tranche de 10 points consommés ajoute +5 min d’audio offertes.`,
              `Welcome points valid ${welcomeDays} days + 2 free hours of voice that never expire. Purchased packs are valid ${defaultPurchasedDays} days by default and every 10 points spent adds +5 free voice minutes.`,
            )}
          </p>
        </div>

        <div className="landing-pricing-free-strip">
          <CheckCircle2 size={18} aria-hidden="true" />
          <p>
            <strong>{tr("Toujours gratuit : ", "Always free: ")}</strong>
            {tr(
              "création et édition manuelle du profil, export PDF/Word illimité (ATS), suivi de candidatures et vitrine publique.",
              "profile building and manual editing, unlimited ATS PDF/Word exports, application tracking, and public showcase.",
            )}
          </p>
        </div>

        {packs.length > 0 && (
          <div className="points-packs" style={{ marginTop: 18 }}>
            {packs.map((pack) => {
              const pricing = effectivePackPrice(pack);
              const promoLabel = packPromoLabel(pack, locale);
              const isFeatured = pack.featured ?? pack.id === "medium";
              const cardValidityDays = effectivePackValidityDays(pack, defaultPurchasedDays);
              return (
                <article className={`panel points-pack-card ${isFeatured ? "is-featured" : ""}`} key={pack.id}>
                  <div className="points-pack-head">
                    <h3>{packDisplayName(pack, locale)}</h3>
                    {(isFeatured || pricing.hasPromo) && (
                      <div className="points-pack-badges">
                        {isFeatured && (
                          <span className="points-pack-featured-badge">{tr("Recommandé", "Recommended")}</span>
                        )}
                        {pricing.hasPromo && (
                          <span className="points-pack-promo-badge">
                            -{pricing.discountPercent}%{promoLabel ? ` · ${promoLabel}` : ""}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="points-pack-points">{pack.points} points</p>
                  {packValueSummary(pack.points, locale, fullCycleCost) && (
                    <p className="points-pack-estimate">{packValueSummary(pack.points, locale, fullCycleCost)}</p>
                  )}
                  <div className="points-pack-price-row">
                    <strong className="points-pack-price">{formatUsdCents(pricing.finalCents, locale)}</strong>
                    {pricing.hasPromo && (
                      <span className="points-pack-old-price">{formatUsdCents(pricing.baseCents, locale)}</span>
                    )}
                  </div>
                  <p className="points-pack-voice">
                    +{packFreeVoiceMinutes(pack.points)} {tr("min audio offertes", "free voice min")}
                  </p>
                  <a
                    className={`button ${isFeatured ? "button-primary" : "button-outline"} points-pack-cta`}
                    href={registrationOpen ? "#connexion" : "#invitation"}
                  >
                    {tr("Commencer", "Get started")}
                  </a>
                  <p className="points-pack-validity">
                    {tr(`Valable ${cardValidityDays} jours`, `Valid ${cardValidityDays} days`)}
                  </p>
                </article>
              );
            })}
          </div>
        )}

        <div className="landing-cost-pills">
          <span>{tr("Analyse d’offre : 10 pts", "Job-fit analysis: 10 pts")}</span>
          <span>{tr("CV ciblé : 10 pts", "Tailored CV: 10 pts")}</span>
          <span>{tr("Lettre : 10 pts", "Cover letter: 10 pts")}</span>
          <span>{tr("Préparation entretien : 10 pts", "Interview prep: 10 pts")}</span>
          <span>{tr("Audio : 2 h offertes", "Voice: 2 free hours")}</span>
          <Link href="/points">{tr("Voir tout le barème →", "See full pricing →")}</Link>
        </div>
      </section>

      {/* 3-Step Getting Started */}
      <section className="landing-section">
        <div className="landing-section-heading">
          <h2>{tr("Commencez simplement. Avancez à votre rythme.", "Start simply. Move at your own pace.")}</h2>
        </div>
        <div className="landing-steps">
          {[
            [
              tr("Rassemblez votre parcours", "Bring your experience together"),
              tr(
                "Importez un CV PDF/Word (ou votre profil LinkedIn en PDF) ou décrivez vos expériences au clavier ou à la voix.",
                "Import a PDF/Word CV (or your LinkedIn PDF) or describe your experience by keyboard or voice.",
              ),
            ],
            [
              tr("Analysez & adaptez", "Analyze & tailor"),
              tr(
                "Vérifiez votre score d’adéquation avant de générer un CV, une lettre et une préparation d’entretien fidèles à vos faits.",
                "Check your fit score before generating a CV, cover letter, and interview prep grounded in your facts.",
              ),
            ],
            [
              tr("Exportez & suivez", "Export & track"),
              tr(
                "Téléchargez en PDF/Word, partagez votre vitrine révocable et suivez vos entretiens.",
                "Download PDF/Word, share your revocable showcase and track interviews.",
              ),
            ],
          ].map(([title, text], i) => (
            <article key={title}>
              <span className="landing-step" aria-hidden="true">{i + 1}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <div className="landing-assurances">
        <p>
          <ShieldCheck size={24} />
          <span>
            <strong>{tr("Privé par défaut · RGPD", "Private by default · GDPR")}</strong>
            {tr("Données hébergées en Europe. Vous choisissez ce que vous partagez.", "EU-hosted data. You control every shared link.")}
          </span>
        </p>
        <p>
          <Mic size={24} />
          <span>
            <strong>{tr("Au clavier ou à la voix", "Type or speak")}</strong>
            {tr("Relisez et validez chaque proposition avant sauvegarde.", "Review and approve every suggestion before saving.")}
          </span>
        </p>
        <p>
          <CalendarDays size={24} />
          <span>
            <strong>{tr("Coûts IA transparents", "Transparent AI costs")}</strong>
            {tr("Les points consommés sont affichés avant chaque action IA.", "Point costs are shown clearly before every AI action.")}
          </span>
        </p>
      </div>
    </>
  );
}
