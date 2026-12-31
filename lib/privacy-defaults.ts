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
  siteUrl: "https://careerstudio.boostify.app",
  hosting: {
    fr: "Application hébergée sur Google Cloud Run, région europe-west1 (Saint-Ghislain, Belgique, UE) — Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Irlande. Base de données et authentification hébergées sur Supabase, région West EU (Irlande, eu-west-1, UE).",
    en: "Application hosted on Google Cloud Run, region europe-west1 (Saint-Ghislain, Belgium, EU) — Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Ireland. Database and authentication hosted on Supabase, region West EU (Ireland, eu-west-1, EU).",
  },
  transfers: {
    fr: "L’hébergement applicatif et la base de données principale sont situés dans l’Union européenne. Lorsque le recours à un fournisseur d’API IA ou de support implique un transfert hors de l’Espace économique européen (EEE), celui-ci est encadré par les clauses contractuelles types (CCT) de la Commission européenne ou le cadre UE–États-Unis (Data Privacy Framework) selon le prestataire.",
    en: "Application hosting and the primary database are located within the European Union. Where invoking a configured AI API or support provider involves a transfer outside the European Economic Area (EEA), such transfers rely on the European Commission’s Standard Contractual Clauses (SCCs) or the EU–US Data Privacy Framework, depending on the provider.",
  },
  ai: {
    fr: "Les fonctionnalités d’IA reposent sur des API professionnelles configurées côté serveur. Seules les données nécessaires à l’action demandée sont transmises ; les contenus ne sont pas utilisés pour l’entraînement des modèles dans le cadre des offres API payantes configurées par l’éditeur.",
    en: "AI features rely on server-side professional API endpoints. Only the data required for the requested action is transmitted; under the paid API plans configured by the operator, user content is not used to train foundation models.",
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
