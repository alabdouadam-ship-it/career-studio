/**
 * Pre-charge sanity check for job offer inputs before running a paid `analyze_job` call.
 * Detects accidental dashboard/UI text dumps or inputs lacking job-offer signals so the
 * user can fix the text (0 points charged) or explicitly confirm continuing.
 */
const UI_DUMP_MARKERS = [
  "tableau de bord",
  "mes points",
  "déconnexion",
  "deconnexion",
  "paramètres",
  "parametres",
  "mon profil",
  "exporter en pdf",
  "rechercher une candidature",
  "sign out",
  "my points",
  "cookie preferences",
  "skip to content",
  "navigation principale",
  "historique des candidatures",
  "vérifier la file",
];

const JOB_OFFER_SIGNAL_RE =
  /\b(poste|mission|missions|profil|comp[ée]tences|exp[ée]rience|cdi|cdd|stage|alternance|salaire|candidature|recrut\w*|r[ôo]le|responsibilit\w*|requirement\w*|qualification\w*|hiring|apply|engineer|developer|manager|analyst|architect|consultant|technician|skills|team|company|entreprise|certification|dipl[ôo]me|degree|full-time|part-time|remote|t[ée]l[ée]travail|hybrid)\b/i;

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
  if (clean.length < 30) {
    return { suspicious: true, reason: "missing_offer_signals" };
  }

  const lower = clean.toLowerCase();
  const uiMarkerHits = UI_DUMP_MARKERS.filter((marker) => lower.includes(marker)).length;
  const hasJobSignal =
    JOB_OFFER_SIGNAL_RE.test(clean) ||
    JOB_OFFER_SIGNAL_RE.test((jobTitle ?? "").trim());

  if (uiMarkerHits >= 3) {
    return { suspicious: true, reason: "ui_dump" };
  }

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

  if (!hasJobSignal && !(company ?? "").trim()) {
    return { suspicious: true, reason: "missing_offer_signals" };
  }
  if (!hasJobSignal) {
    return { suspicious: true, reason: "missing_offer_signals" };
  }

  return { suspicious: false, reason: "ok" };
}
