// Operating privacy & legal defaults for Career Studio.
// Environment variables PRIVACY_* override these defaults when set in production.
export const privacyDefaults = {
  controllerName: {
    fr: "Adam AL ABDOU — Entrepreneur Individuel (Auto Entrepreneur), France",
    en: "Adam AL ABDOU — Sole Proprietor (Auto Entrepreneur), France",
  },
  controllerAddress: {
    fr: "Tours (37000), Indre-et-Loire, France · Coordonnées complètes communiquées sur demande par e-mail.",
    en: "Tours (37000), Indre-et-Loire, France · Full legal details available upon request by email.",
  },
  contactEmail: "adam.alabdou@outlook.com",
  siteUrl: "https://careerstudio.botsify.app",
  hosting: {
    fr: "Application hébergée sur Google Cloud Run, région europe-west1 (Saint-Ghislain, Belgique, UE) — Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Irlande. Base de données et authentification hébergées sur Supabase, région West EU (Irlande, eu-west-1, UE).",
    en: "Application hosted on Google Cloud Run, region europe-west1 (Saint-Ghislain, Belgium, EU) — Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Ireland. Database and authentication hosted on Supabase, region West EU (Ireland, eu-west-1, EU).",
  },
  transfers: {
    fr: "L’hébergement applicatif, la base de données principale et le fournisseur principal d’IA texte (Mistral AI) sont situés dans l’Union européenne. Lorsque le recours au fournisseur de secours texte ou de transcription vocale (Google Cloud / Gemini), au prestataire de paiement (Stripe) ou à l’envoi d’e-mails transactionnels (Resend) implique un transfert hors de l’Espace économique européen (EEE), celui-ci est encadré par les clauses contractuelles types (CCT) de la Commission européenne ou le cadre UE–États-Unis (Data Privacy Framework) selon le prestataire.",
    en: "Application hosting, the primary database, and the primary text AI provider (Mistral AI) are located within the European Union. Where invoking the fallback text / voice transcription provider (Google Cloud / Gemini), payment processor (Stripe), or transactional email provider (Resend) involves a transfer outside the European Economic Area (EEA), such transfers rely on the European Commission’s Standard Contractual Clauses (SCCs) or the EU–US Data Privacy Framework, depending on the provider.",
  },
  ai: {
    fr: "Les fonctionnalités d’IA reposent sur des API professionnelles payantes configurées côté serveur : Mistral AI (Union européenne) pour le traitement de texte principal, et Google Gemini comme secours texte et pour la transcription vocale. Seules les données nécessaires à l’action demandée sont transmises ; les contenus et enregistrements vocaux ne sont pas utilisés pour l’entraînement des modèles fondateurs dans le cadre de ces offres API payantes.",
    en: "AI features rely on server-side paid professional API endpoints: Mistral AI (European Union) for primary text processing, and Google Gemini as text fallback and for voice transcription. Only the data required for the requested action is transmitted; under these paid API plans, user content and voice recordings are not used to train foundation models.",
  },
  retention: {
    inactiveAccountMonths: 12,
    deletionNoticeDays: 30,
    closedApplicationMonths: 24,
    pastAppointmentMonths: 12,
    recoverableAiResultDays: 30,
    technicalLogDays: 30,
    securityLogDays: 90,
    backupTargetDays: 30,
    completedRightsRequestMonths: 3,
    pointsLedgerAfterClosureMonths: 3,
  },
  purge: { enabled: false, proposedTimeUtc: "03:00", proposedIntervalHours: 24, dryRunRequired: true },
} as const;
