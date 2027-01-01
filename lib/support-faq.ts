import { DOCUMENT_LANGUAGES, DOCUMENT_LANGUAGE_NAMES } from "./career/applications.ts";
import { EDGE_STORE_URL, extensionInstallGuide, extensionKnowledgeLine } from "./extensions.ts";
import type { PointAction } from "./points/catalog.ts";

export type SupportLivePricing = {
  prices: Partial<Record<PointAction, number>>;
  freeVoiceMinutes?: number;
};

export type SupportFaqCategory =
  | "all"
  | "getting_started"
  | "points"
  | "ai_cv"
  | "extensions"
  | "privacy";

export type SupportFaqItem = {
  id: string;
  category: Exclude<SupportFaqCategory, "all">;
  q: { fr: string; en: string };
  a: { fr: string; en: string };
  keywords: string[];
  action?: { href: string; label: { fr: string; en: string } };
};

export const SUPPORT_FAQ_CATEGORIES: Array<{
  id: SupportFaqCategory;
  label: { fr: string; en: string };
}> = [
  { id: "all", label: { fr: "Tout", en: "All" } },
  { id: "getting_started", label: { fr: "Démarrage", en: "Getting started" } },
  { id: "points", label: { fr: "Points & paiement", en: "Points & billing" } },
  { id: "ai_cv", label: { fr: "CV, IA & voix", en: "CV, AI & voice" } },
  { id: "extensions", label: { fr: "Extensions", en: "Extensions" } },
  { id: "privacy", label: { fr: "Confidentialité", en: "Privacy & GDPR" } },
];

export const SUPPORT_QUICK_PROMPTS: Array<{ fr: string; en: string }> = [
  {
    fr: "Comment fonctionnent les points et les packs ?",
    en: "How do points and packs work?",
  },
  {
    fr: "Quelles fonctionnalités sont toujours gratuites ?",
    en: "Which features are always free?",
  },
  {
    fr: "Comment fonctionnent les minutes audio offertes ?",
    en: "How do free voice minutes work?",
  },
  {
    fr: "Comment installer l’extension navigateur ?",
    en: "How do I install the browser extension?",
  },
];

export const SUPPORT_FAQ_ITEMS: SupportFaqItem[] = [
  {
    id: "always-free",
    category: "getting_started",
    q: {
      fr: "Que puis-je faire gratuitement sans dépenser de points ?",
      en: "What can I do for free without spending points?",
    },
    a: {
      fr: "Vous pouvez créer et modifier votre profil complet, éditer vos CV et lettres manuellement, exporter vos documents en PDF ou Word (format ATS), gérer votre suivi de candidatures et partager votre vitrine publique gratuitement, même si votre solde de points est à 0.",
      en: "You can build and edit your full career profile, manually edit CVs and cover letters, export unlimited ATS-friendly PDF or Word files, track applications, and share your public showcase for free—even with a 0-point balance.",
    },
    keywords: [
      "gratuit",
      "free",
      "sans ia",
      "manuel",
      "export",
      "pdf",
      "word",
      "solde",
      "zero",
      "0",
    ],
  },
  {
    id: "welcome-points",
    category: "points",
    q: {
      fr: "Comment fonctionnent les points de bienvenue ?",
      en: "How do welcome points work?",
    },
    a: {
      fr: "Chaque nouveau compte reçoit automatiquement des points de bienvenue (valables 90 jours) ainsi que 2 heures d’enregistrement vocal offertes pour bâtir son profil gratuitement (import CV, dictée vocale, structuration et revue d’expériences). Les points ne sont utilisés que pour l’analyse d’offre, le CV ciblé, la lettre, la préparation et le compte rendu d’entretien.",
      en: "Every new account automatically receives welcome points (valid for 90 days) plus 2 hours of free voice recording to build your profile for free (CV import, voice dictation, experience structuring and review). Points are only used for offer analysis, tailored CVs, cover letters, and interview prep/debriefs.",
    },
    keywords: [
      "bienvenue",
      "welcome",
      "inscription",
      "signup",
      "offert",
      "promo",
      "lancement",
      "90 jours",
      "90 days",
    ],
    action: { href: "/points", label: { fr: "Voir mes points et tarifs", en: "View points & pricing" } },
  },
  {
    id: "packs-stripe",
    category: "points",
    q: {
      fr: "Comment acheter un pack de points (paiement Stripe, validité) ?",
      en: "How do I buy a point pack (Stripe payment, validity)?",
    },
    a: {
      fr: "Il n’y a aucun abonnement. Les packs de points s’achètent en paiement unique sécurisé via Stripe depuis la page « Mes points ». Les crédits sont ajoutés instantanément après validation du paiement. Chaque pack acheté est valable 365 jours par défaut (ou selon la durée spécifique indiquée sur la carte en cas de promotion), et chaque tranche de 10 points consommés ajoute automatiquement +5 minutes audio offertes (300 min max).",
      en: "There is no subscription. Point packs are one-time secure payments processed via Stripe from the « My points » page. Credits are added instantly once payment is confirmed. Purchased packs are valid for 365 days by default (or the custom promo duration displayed on the pack card), and every 10 points spent automatically adds +5 free voice minutes (300 min max).",
    },
    keywords: [
      "acheter",
      "buy",
      "pack",
      "stripe",
      "paiement",
      "payment",
      "carte",
      "card",
      "abonnement",
      "subscription",
      "validite",
      "validity",
      "365",
      "expire",
    ],
    action: { href: "/points", label: { fr: "Voir les packs disponibles", en: "View available packs" } },
  },
  {
    id: "zero-balance",
    category: "points",
    q: {
      fr: "Que se passe-t-il si mon solde de points atteint 0 ?",
      en: "What happens if my point balance reaches 0?",
    },
    a: {
      fr: "Vos données, CV, lettres, candidatures et liens partagés restent intégralement accessibles. Seules les nouvelles générations IA demandent des points. Vous pouvez recharger un pack à tout moment sans perdre votre historique.",
      en: "All your data, CVs, letters, applications, and shared links stay completely accessible. Only new AI generations require points. You can top up with a point pack anytime without losing your history.",
    },
    keywords: ["solde", "epuise", "zero", "0", "empty", "recharger", "top up", "bloque"],
  },
  {
    id: "voice-minutes",
    category: "ai_cv",
    q: {
      fr: "Comment fonctionnent la dictée vocale et les minutes audio offertes ?",
      en: "How do voice recording and free voice minutes work?",
    },
    a: {
      fr: "À l’inscription, vous disposez de 2 heures audio offertes (0 point pour transcrire et structurer votre expérience, jusqu’à 5 min par enregistrement). Ces minutes audio offertes n’ont aucune date d’expiration, même pour les 2 h de bienvenue. En plus, chaque tranche de 10 points consommés ajoute automatiquement +5 minutes audio offertes (soit 1 min par 2 points, 300 min max). Une fois les minutes offertes épuisées, la transcription coûte 1 point par minute.",
      en: "On sign-up, you receive 2 hours of free voice time (0 points to transcribe and structure your experience, up to 5 min per recording). Free voice minutes never expire, including the 2 welcome hours. Every 10 points you spend automatically adds +5 free voice minutes (1 min per 2 points, 300 min max). After free minutes are used, transcription costs 1 point per minute.",
    },
    keywords: [
      "audio",
      "voix",
      "voice",
      "micro",
      "transcription",
      "dictee",
      "minutes",
      "offertes",
      "transcribe",
    ],
  },
  {
    id: "ai-truthfulness",
    category: "ai_cv",
    q: {
      fr: "L’IA risque-t-elle d’inventer des expériences sur mon CV ?",
      en: "Could the AI invent fake experience on my CV?",
    },
    a: {
      fr: "Career Studio demande à l’IA de s’appuyer uniquement sur votre profil et de signaler les informations manquantes comme points à confirmer. Comme tout outil d’IA peut encore commettre une erreur ou mal interpréter une nuance, vérifiez toujours vos noms, dates, chiffres, diplômes et réalisations avant d’envoyer un document.",
      en: "Career Studio instructs the AI to rely only on your profile and to flag missing details as confirmation questions. Because AI can still make mistakes or misread nuance, always review names, dates, numbers, qualifications, and achievements before sending a document.",
    },
    keywords: [
      "inventer",
      "hallucination",
      "fake",
      "verite",
      "fiable",
      "truthful",
      "verifier",
      "relire",
      "review",
      "cv",
      "ia",
      "ai",
      "experiences",
      "مراجعة",
      "المراجعة",
      "أرقام",
      "الأرقام",
      "شهادات",
      "الشهادات",
      "دقة",
      "اختراع",
    ],
  },
  {
    id: "supported-languages",
    category: "ai_cv",
    q: {
      fr: "Dans quelles langues puis-je générer mon CV et ma lettre ?",
      en: "Which languages are supported for generating my CV and cover letter?",
    },
    a: {
      fr: `La génération IA de CV et de lettres de motivation est actuellement disponible uniquement en ${DOCUMENT_LANGUAGES.map((code) => DOCUMENT_LANGUAGE_NAMES[code]).join(" et ")}. Vous pouvez toutefois dicter une expérience ou discuter avec cet assistant dans d’autres langues (par exemple en arabe).`,
      en: `AI CV and cover letter generation currently supports ${DOCUMENT_LANGUAGES.map((code) => DOCUMENT_LANGUAGE_NAMES[code]).join(" and ")} only. You can still dictate an experience or chat with this assistant in other languages (such as Arabic).`,
    },
    keywords: [
      "langue",
      "langues",
      "language",
      "languages",
      "arabe",
      "arabic",
      "francais",
      "french",
      "anglais",
      "english",
      "cv",
      "lettre",
      "letter",
      "عربي",
      "عربية",
      "العربية",
      "لغة",
      "لغات",
      "سيرة",
      "خطاب",
    ],
  },
  {
    id: "job-fit-tailoring",
    category: "ai_cv",
    q: {
      fr: "Comment analyser une offre et générer un CV ou une lettre ciblés ?",
      en: "How do I analyze a job offer and generate a tailored CV or cover letter?",
    },
    a: {
      fr: "Complétez d’abord votre profil (en important un CV existant, en dictant ou en saisissant vos expériences). Ensuite, collez une offre d’emploi ou capturez-la en 1 clic via l’extension navigateur pour obtenir un score d’adéquation détaillé, un CV ciblé, une lettre de motivation personnalisée et une fiche de préparation d’entretien.",
      en: "First build your profile (by importing an existing CV, recording audio, or typing experiences). Then paste a job offer or capture it in 1 click via the browser extension to get a detailed fit analysis, a tailored CV, a custom cover letter, and an interview prep sheet.",
    },
    keywords: [
      "offre",
      "job",
      "analyser",
      "analyze",
      "score",
      "fit",
      "lettre",
      "cover letter",
      "entretien",
      "interview",
      "adapter",
      "tailor",
    ],
  },
  {
    id: "export-ats",
    category: "ai_cv",
    q: {
      fr: "Puis-je exporter mes CV et lettres en PDF ou Word (ATS) ?",
      en: "Can I export my CVs and cover letters to PDF or Word (ATS)?",
    },
    a: {
      fr: "Oui ! Tous les exports PDF et Word (.docx) sont illimités et 100 % gratuits. Les modèles sont conçus pour être lisibles par les systèmes de tri automatique (ATS) utilisés par les recruteurs.",
      en: "Yes! All PDF and Word (.docx) exports are unlimited and 100% free. Layouts are engineered to stay clean and readable by recruiter Applicant Tracking Systems (ATS).",
    },
    keywords: ["export", "pdf", "word", "docx", "ats", "telecharger", "download", "imprimer"],
  },
  {
    id: "browser-extensions",
    category: "extensions",
    q: {
      fr: "Comment installer et utiliser l’extension navigateur ?",
      en: "How do I install and use the browser extension?",
    },
    a: {
      fr: extensionInstallGuide("fr"),
      en: extensionInstallGuide("en"),
    },
    keywords: [
      "extension",
      "chrome",
      "edge",
      "firefox",
      "navigateur",
      "browser",
      "capture",
      "installer",
      "addon",
    ],
    action: {
      href: EDGE_STORE_URL,
      label: {
        fr: "Installer sur Microsoft Edge",
        en: "Install on Microsoft Edge",
      },
    },
  },
  {
    id: "public-showcase",
    category: "getting_started",
    q: {
      fr: "Comment fonctionnent la vitrine publique et la prise de rendez-vous ?",
      en: "How do the public showcase and calendar booking link work?",
    },
    a: {
      fr: "Votre espace est privé par défaut. Si vous souhaitez partager votre profil ou un CV avec un recruteur, vous créez explicitement un lien partagé que vous pouvez révoquer à tout moment. Vous pouvez également activer des créneaux de disponibilité pour permettre aux recruteurs de réserver un échange.",
      en: "Your workspace is private by default. When you want to share your profile or a CV with a recruiter, you explicitly generate a share link that you can revoke anytime. You can also enable availability slots so recruiters can book a call with you.",
    },
    keywords: [
      "vitrine",
      "showcase",
      "partage",
      "share",
      "lien",
      "link",
      "calendrier",
      "calendar",
      "rendez-vous",
      "booking",
      "recruteur",
    ],
  },
  {
    id: "receipts-refunds",
    category: "points",
    q: {
      fr: "Comment obtenir un reçu ou demander de l’aide sur un paiement ?",
      en: "How do I get a receipt or report a payment issue?",
    },
    a: {
      fr: "Après chaque achat Stripe, un e-mail de confirmation avec le détail des crédits et la date de validité est envoyé automatiquement (ainsi que le reçu/facture Stripe). En cas d’erreur technique ou de double facturation, ouvrez une demande d’assistance ci-dessous en précisant la date et l’e-mail du compte.",
      en: "After every Stripe purchase, a confirmation email with your credited points and expiry date is sent automatically (along with the Stripe receipt/invoice). In case of a technical error or duplicate charge, open a support request below with the date and your account email.",
    },
    keywords: [
      "recu",
      "receipt",
      "facture",
      "invoice",
      "remboursement",
      "refund",
      "double",
      "erreur",
      "stripe",
      "paiement",
      "billing",
    ],
    action: { href: "/terms", label: { fr: "Consulter les conditions", en: "Read Terms of Use" } },
  },
  {
    id: "emails-notifications",
    category: "getting_started",
    q: {
      fr: "Comment recevoir les réponses du support et les notifications e-mail ?",
      en: "How do support replies and email notifications work?",
    },
    a: {
      fr: "Les confirmations d’achat Stripe, les rendez-vous calendrier et les alertes importantes sont envoyés depuis noreply@careerstudio.botsify.app (pensez à vérifier vos spams si besoin). Les réponses à vos tickets d’assistance s’affichent directement ici dans l’onglet Assistance.",
      en: "Stripe purchase confirmations, calendar booking alerts, and important notices are sent from noreply@careerstudio.botsify.app (check spam if needed). Replies to your support tickets appear directly here inside the Support tab.",
    },
    keywords: [
      "email",
      "e-mail",
      "mail",
      "notification",
      "spam",
      "reponse",
      "reply",
      "resend",
      "alerte",
    ],
  },
  {
    id: "privacy-gdpr",
    category: "privacy",
    q: {
      fr: "Comment exporter mes données ou supprimer mon compte (RGPD) ?",
      en: "How do I export my data or delete my account (GDPR)?",
    },
    a: {
      fr: "Vous gardez le contrôle total sur vos données : depuis la page « Mes données et mes droits », vous pouvez télécharger une archive JSON complète de votre espace ou demander la suppression définitive de votre compte à tout moment. Vos données ne sont jamais vendues ni partagées à des tiers publicitaires.",
      en: "You stay in full control of your data: from the « My data and rights » page, you can download a complete JSON archive of your workspace or permanently delete your account at any time. Your data is never sold or shared with advertisers.",
    },
    keywords: [
      "rgpd",
      "gdpr",
      "supprimer",
      "delete",
      "effacer",
      "compte",
      "account",
      "donnees",
      "data",
      "confidentialite",
      "privacy",
      "exporter",
    ],
    action: { href: "/privacy/rights", label: { fr: "Mes données et mes droits", en: "My data & rights" } },
  },
  {
    id: "security-login",
    category: "privacy",
    q: {
      fr: "Comment fonctionne la connexion sécurisée à Career Studio ?",
      en: "How does secure sign-in work on Career Studio?",
    },
    a: {
      fr: "La connexion s’effectue de façon sécurisée via Google (OAuth via Supabase), sans que Career Studio ne stocke jamais votre mot de passe. Si vous rencontrez un blocage d’accès ou une session expirée, déconnectez-vous puis reconnectez-vous ou ouvrez un ticket ci-dessous.",
      en: "Sign-in is handled securely via Google (OAuth through Supabase), so Career Studio never stores your password. If you run into an access issue or expired session, sign out and back in, or open a support ticket below.",
    },
    keywords: [
      "connexion",
      "login",
      "google",
      "oauth",
      "mot de passe",
      "password",
      "securite",
      "security",
      "session",
      "acces",
    ],
  },
];

export function normalizeSupportText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, " ")
    .trim();
}

const STOP_WORDS = new Set([
  "le", "la", "les", "un", "une", "des", "du", "de", "d", "et", "ou", "a", "au", "aux", "en",
  "dans", "sur", "pour", "par", "avec", "sans", "est", "sont", "je", "mon", "ma", "mes", "comment",
  "quoi", "que", "qui", "peux", "puis", "the", "a", "an", "and", "or", "to", "of", "in", "on",
  "for", "with", "is", "are", "how", "what", "can", "my", "do", "does", "i", "it",
]);

function tokenize(value: string): string[] {
  return normalizeSupportText(value)
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function scoreItem(item: SupportFaqItem, tokens: string[], normalizedQuery: string, locale: "fr" | "en"): number {
  if (!tokens.length) return 0;
  const qText = normalizeSupportText(item.q[locale] + " " + item.q[locale === "fr" ? "en" : "fr"]);
  const aText = normalizeSupportText(item.a[locale] + " " + item.a[locale === "fr" ? "en" : "fr"]);
  const kwText = normalizeSupportText(item.keywords.join(" "));

  let score = 0;
  if (normalizedQuery.length >= 4 && qText.includes(normalizedQuery)) {
    score += 8;
  }
  for (const token of tokens) {
    if (qText.includes(token)) score += 4;
    if (kwText.includes(token)) score += 3;
    if (aText.includes(token)) score += 1;
  }
  return score;
}

export function searchFaq(
  query: string,
  category: SupportFaqCategory,
  locale: "fr" | "en",
): SupportFaqItem[] {
  const pool =
    category === "all"
      ? SUPPORT_FAQ_ITEMS
      : SUPPORT_FAQ_ITEMS.filter((item) => item.category === category);

  const normalized = normalizeSupportText(query);
  if (!normalized) return pool;

  const tokens = tokenize(query);
  if (!tokens.length) return pool;

  return pool
    .map((item) => ({ item, score: scoreItem(item, tokens, normalized, locale) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

const TICKET_INTENT_RE =
  /\b(bug|erreur|error|crash|bloque|blocked|remboursement|refund|double|factur|charge|dispute|suspendu|suspended|impossible|marche pas|not working|broken|humain|human|agent|equipe|team|contact)\b/i;

export function matchSupportFaq(
  question: string,
  locale: "fr" | "en",
): {
  best: SupportFaqItem | null;
  related: SupportFaqItem[];
  confident: boolean;
  suggestTicket: boolean;
} {
  const normalized = normalizeSupportText(question);
  const tokens = tokenize(question);
  const ranked = SUPPORT_FAQ_ITEMS.map((item) => ({
    item,
    score: scoreItem(item, tokens, normalized, locale),
  }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const best = ranked[0]?.item ?? null;
  const topScore = ranked[0]?.score ?? 0;
  const confident = topScore >= 5;
  const related = ranked.slice(0, 3).map((entry) => entry.item);
  const hasTicketIntent = TICKET_INTENT_RE.test(normalized);

  return {
    best,
    related,
    confident,
    suggestTicket: !confident || hasTicketIntent,
  };
}

export function formatLivePricingContext(livePricing?: SupportLivePricing): string {
  if (!livePricing?.prices) return "";
  const p = livePricing.prices;
  const rows: string[] = [];
  if (typeof p.analyze_job === "number") rows.push(`analyze a job offer (analyze_job): ${p.analyze_job} points`);
  if (typeof p.rewrite_cv === "number") rows.push(`generate/tailor a CV (rewrite_cv): ${p.rewrite_cv} points`);
  if (typeof p.generate_letter === "number") rows.push(`generate a cover letter (generate_letter): ${p.generate_letter} points`);
  if (typeof p.prepare_interview === "number") rows.push(`interview preparation — independent service (prepare_interview): ${p.prepare_interview} points`);
  if (typeof p.interview_report === "number") rows.push(`interview debrief — independent service (interview_report): ${p.interview_report} points`);
  if (typeof p.extract_profile === "number") rows.push(`extract profile from CV (extract_profile): 3/day · 15/month free, then ${p.extract_profile} points`);
  if (typeof p.structure_experience === "number") rows.push(`structure experience from text/voice (structure_experience): 30/month free, then ${p.structure_experience} points`);
  if (typeof p.review_experience === "number") rows.push(`review an experience with AI (review_experience): 30/month free, then ${p.review_experience} points`);
  if (typeof p.transcribe === "number") rows.push(`audio transcription (transcribe): 2 h free + 5 min per 10 pts spent (300 min max), then ${p.transcribe} pt/min`);
  if (!rows.length) return "";
  const voiceNote =
    typeof livePricing.freeVoiceMinutes === "number" && livePricing.freeVoiceMinutes > 0
      ? ` Free voice minutes currently available: ${livePricing.freeVoiceMinutes} min.`
      : "";
  return `- Current verified point costs for this account: ${rows.join("; ")}.${voiceNote} Always note that exact costs can vary by account or active promotion and are always displayed before confirmation.`;
}

const PURE_PRICING_ASK_RE = /(?:نقط|تكلف|كلف|سعر|أسعار|point|pts|cost|price|combien|co[ûu]te|tarif)/i;
const NON_PRICING_TOPIC_RE =
  /(?:تضمن|اختلاق|أرقام|شهادات|دقة|مراجعة|محتوى|لغة|لغات|عربي|عربية|فرنسي|إنجليزي|امتداد|إضافة|extension|chrome|edge|firefox|rgpd|gdpr|supprim|delete|rembours|refund|double|erreur|bug|hallucination|truthful|language|languages|arabic|privacy|vitrine|showcase|calendrier|calendar|stripe|pack|validit)/i;

/**
 * Returns true when the user is asking ONLY about point costs/pricing (e.g.
 * "كم نقطة يكلف تحليل عرض واحد؟") without mixing unrelated topics.
 */
export function isPurePricingQuestion(message: string): boolean {
  const trimmed = message.trim();
  return PURE_PRICING_ASK_RE.test(trimmed) && !NON_PRICING_TOPIC_RE.test(trimmed);
}

export function formatDirectPricingReply(
  message: string,
  locale: "fr" | "en",
  livePricing?: SupportLivePricing,
): string | null {
  if (!livePricing?.prices) return null;
  if (!PURE_PRICING_ASK_RE.test(message)) return null;
  const p = livePricing.prices;
  const hasAnalyze = typeof p.analyze_job === "number";
  const hasCv = typeof p.rewrite_cv === "number";
  const hasLetter = typeof p.generate_letter === "number";
  if (!hasAnalyze && !hasCv && !hasLetter) return null;

  const isArabic = /[\u0600-\u06ff]/.test(message);
  const asksBundle = /(?:إجمالي|إجمال|مع|سيرة|خطاب|total|cv|lettre|letter|bundle|ensemble)/i.test(message);
  if (isArabic) {
    if (asksBundle && hasAnalyze && hasCv && hasLetter) {
      const docs = p.rewrite_cv! + p.generate_letter!;
      const total = p.analyze_job! + docs;
      return `يكلف تحليل العرض ${p.analyze_job} نقاط، وإعداد السيرة والخطاب معًا ${docs} نقطة، بإجمالي ${total} نقطة حسب سعر حسابك الحالي.`;
    }
    if (hasAnalyze) {
      return `تحليل عرض واحد يكلف ${p.analyze_job} نقاط حسب سعر حسابك الحالي.`;
    }
  }
  if (locale === "fr") {
    if (asksBundle && hasAnalyze && hasCv && hasLetter) {
      const docs = p.rewrite_cv! + p.generate_letter!;
      const total = p.analyze_job! + docs;
      return `L’analyse d’une offre coûte ${p.analyze_job} points, et le CV + la lettre ensemble ${docs} points. Total : ${total} points selon le tarif actuel de votre compte.`;
    }
    if (hasAnalyze) {
      return `L’analyse d’une offre coûte ${p.analyze_job} points selon le tarif actuel de votre compte.`;
    }
  }
  if (asksBundle && hasAnalyze && hasCv && hasLetter) {
    const docs = p.rewrite_cv! + p.generate_letter!;
    const total = p.analyze_job! + docs;
    return `Analyzing an offer costs ${p.analyze_job} points, and CV + cover letter together cost ${docs} points (${total} points total at your current account rate).`;
  }
  return hasAnalyze
    ? `Analyzing one job offer costs ${p.analyze_job} points at your current account rate.`
    : null;
}

export function buildSupportKnowledgePrompt(
  locale: "fr" | "en",
  related: SupportFaqItem[],
  livePricing?: SupportLivePricing,
): string {
  const faqSnippets = (related.length ? related : SUPPORT_FAQ_ITEMS.slice(0, 6))
    .map((item) => `- Q: ${item.q[locale]}\n  A: ${item.a[locale]}`)
    .join("\n");
  const supportedDocumentLanguages = DOCUMENT_LANGUAGES.map(
    (code) => DOCUMENT_LANGUAGE_NAMES[code],
  ).join(", ");
  const livePricingLine = formatLivePricingContext(livePricing);

  return [
    "You are the friendly, concise Career Studio Help Center assistant.",
    "Reply in the exact same language the user writes in (French, English, Arabic, etc.). When replying in Arabic, use natural terminology ('خطاب التقديم' rather than 'خطاب التغطية'), proper masculine agreement ('المحتوى الذي ينتجه الذكاء الاصطناعي', never 'تنتجه الذكاء الاصطناعي'), and separate advice into crisp paragraphs.",
    "Answer ONLY what the user actually asked concisely. When the user asks solely about point costs or pricing, give the direct per-action cost and total for their account in 1–2 short sentences with NO unrelated paragraphs about supported document languages or generic AI-review disclaimers.",
    "Answer ONLY using verified Career Studio facts below. Never invent prices, discounts, features, UI buttons, screen steps, or promises.",
    "If you cannot confirm a specific button label, setting, or workflow from the facts below, say clearly that you cannot confirm it rather than guessing.",
    "If the user points out a mistake in an earlier answer, acknowledge the specific inaccurate point directly before giving the corrected fact.",
    "Core verified facts:",
    "- Always free (even with 0 points): career profile editing, manual CV/letter editing, unlimited ATS PDF/Word exports, application tracking, public showcase sharing.",
    "- Complete job application = 30 points (analyze job offer 10 + tailored CV 10 + cover letter 10). Interview preparation (10 pts) and interview debrief (5 pts) are separate independent services.",
    "- Welcome points: granted on sign-up, valid 90 days, plus 2 hours (120 min) of free voice recording with no expiry.",
    "- Purchased point packs: one-time secure payment via Stripe (no subscription), valid 365 days by default (or custom promo validity shown on the pack card). Every 10 points spent adds +5 free voice minutes (up to 300 min max, no expiry).",
    ...(livePricingLine ? [livePricingLine] : []),
    `- Supported CV & cover letter generation languages: ${supportedDocumentLanguages} only. Do NOT claim that AI CV or cover letter generation supports Arabic or other unlisted languages. Voice input and this help chat can handle other languages (including Arabic), but generated CV and letter documents currently output only in ${supportedDocumentLanguages}.`,
    "- AI truthfulness & human review (include when the user asks about AI accuracy, truthfulness, or document reliability): Career Studio instructs the AI to rely only on supplied profile facts and to flag missing details as confirmation questions, but AI can still make mistakes or misread nuance. Never guarantee that AI output is error-free or safe to send without reading it; always advise reviewing names, dates, numbers, qualifications, and achievements before sending.",
    extensionKnowledgeLine(),
    "- Privacy & GDPR: private by default; self-service JSON export and account deletion at /privacy/rights; Google OAuth sign-in.",
    "- Purchase receipts are emailed automatically from noreply@careerstudio.botsify.app.",
    "- Self-service first: your goal is to resolve the user's question directly and completely. Do NOT suggest opening a support ticket, contacting support, or emailing the team unless the user explicitly asks how to reach a human or reports a concrete billing/account error that cannot be solved by self-service.",
    "Relevant FAQ entries:",
    faqSnippets,
    "Keep answers crisp (2-5 short sentences or clean bullet points). Do not use markdown code blocks.",
  ].join("\n");
}
