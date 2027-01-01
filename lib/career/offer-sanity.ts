/**
 * Pre-charge sanity check for job offer inputs before running a paid `analyze_job` call.
 * Detects accidental dashboard/UI text dumps (including pipe/bullet navigation bars) or
 * inputs lacking job-offer signals while welcoming short and non-tech FR/EN job postings.
 */
const UI_DUMP_MARKERS = [
  "tableau de bord",
  "dashboard",
  "mes points",
  "my points",
  "mon profil",
  "my profile",
  "mes candidatures",
  "my applications",
  "déconnexion",
  "deconnexion",
  "sign out",
  "logout",
  "paramètres",
  "parametres",
  "settings",
  "assistance",
  "help",
  "exporter en pdf",
  "rechercher une candidature",
  "cookie preferences",
  "skip to content",
  "navigation principale",
  "historique des candidatures",
  "vérifier la file",
  "mon compte",
  "my account",
];

const NAV_SEGMENT_WORDS = new Set([
  ...UI_DUMP_MARKERS,
  "skills",
  "compétences",
  "competences",
  "aide",
  "accueil",
  "home",
  "login",
  "connexion",
  "profil",
  "profile",
  "cv",
  "lettre",
  "letter",
  "calendrier",
  "calendar",
  "support",
]);

const JOB_OFFER_SIGNAL_RE =
  /\b(poste|mission|missions|profil|comp[ée]tences|exp[ée]rience|cdi|cdd|stage|alternance|salaire|r[ée]mun[ée]ration|contrat|candidature|recrut\w*|recherche|cherche|postule\w*|horaires?|temps\s+(?:plein|partiel)|autonome|boutique|magasin|atelier|chantier|cuisine|boulanger\w*|p[âa]tissier\w*|serveur\w*|vendeur\w*|chauffeur\w*|livreur\w*|infirmier\w*|comptable|assistant\w*|technicien\w*|r[ôo]le|responsibilit\w*|requirement\w*|qualification\w*|hiring|apply|looking\s+for|wanted|vacancy|position|salary|hourly|hours|shifts?|engineer|developer|manager|analyst|architect|consultant|technician|skills|team|company|entreprise|certification|dipl[ôo]me|degree|full-time|part-time|remote|t[ée]l[ée]travail|hybrid|cv|resume)\b/i;

const APPLY_PHRASE_RE =
  /(?:envoyer\s+(?:votre|ton|un)\s+cv|send\s+your\s+(?:cv|resume)|postuler\s+(?:en\s+ligne|ici|par))/i;

export type OfferSanityResult = {
  suspicious: boolean;
  reason: "ok" | "ui_dump" | "missing_offer_signals";
};

export function inspectOfferInput(
  offerText: string,
  jobTitle?: string,
  company?: string,
): OfferSanityResult {
  const clean = offerText.trim();
  void jobTitle;
  void company;
  if (clean.length < 30) {
    return { suspicious: true, reason: "missing_offer_signals" };
  }

  // 1. Detect navigation bars / pipe-or-bullet-delimited UI menus FIRST,
  //    so an incidental nav label like "Skills" never masks a UI dump.
  const navSegments = clean
    .split(/[|·•›>\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (navSegments.length >= 4) {
    const shortCount = navSegments.filter((s) => s.length <= 28).length;
    const avgLen = navSegments.reduce((sum, s) => sum + s.length, 0) / navSegments.length;
    const navMarkerHits = navSegments.filter((s) => {
      const segLower = s.toLowerCase();
      return (
        NAV_SEGMENT_WORDS.has(segLower) ||
        UI_DUMP_MARKERS.some((marker) => segLower === marker || segLower.includes(marker))
      );
    }).length;
    if (shortCount / navSegments.length >= 0.75 && avgLen <= 22 && navMarkerHits >= 2) {
      return { suspicious: true, reason: "ui_dump" };
    }
  }

  const lower = clean.toLowerCase();
  const uiMarkerHits = UI_DUMP_MARKERS.filter((marker) => lower.includes(marker)).length;
  if (uiMarkerHits >= 3) {
    return { suspicious: true, reason: "ui_dump" };
  }

  // Require an independent job-offer signal in the body text itself so a filled
  // jobTitle alone cannot mask non-offer text like "Welcome back. Here are your saved documents."
  const hasJobSignal = APPLY_PHRASE_RE.test(clean) || JOB_OFFER_SIGNAL_RE.test(clean);

  const lines = clean
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length >= 8 && !hasJobSignal) {
    const shortLines = lines.filter((line) => line.length <= 25).length;
    if (shortLines / lines.length >= 0.65) {
      return { suspicious: true, reason: "ui_dump" };
    }
  }

  if (!hasJobSignal) {
    return { suspicious: true, reason: "missing_offer_signals" };
  }

  return { suspicious: false, reason: "ok" };
}
