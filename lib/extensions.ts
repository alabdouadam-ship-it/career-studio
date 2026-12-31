export type ExtensionStoreId = "edge" | "chrome" | "firefox";
export type ExtensionStoreStatus = "live" | "in_review";

export type ExtensionStoreInfo = {
  id: ExtensionStoreId;
  name: string;
  status: ExtensionStoreStatus;
  url?: string;
};

export const EDGE_STORE_URL =
  "https://microsoftedge.microsoft.com/addons/detail/naalknackambokkafdkhfmikbfamfolc";

export const EXTENSION_STORES: ExtensionStoreInfo[] = [
  {
    id: "edge",
    name: "Microsoft Edge",
    status: "live",
    url: EDGE_STORE_URL,
  },
  {
    id: "chrome",
    name: "Google Chrome",
    status: "in_review",
  },
  {
    id: "firefox",
    name: "Mozilla Firefox",
    status: "in_review",
  },
];

export function extensionAvailabilitySentence(lang: "fr" | "en"): string {
  return lang === "fr"
    ? "Disponible dès maintenant sur Microsoft Edge (en cours de validation sur Chrome et Firefox)."
    : "Available now on Microsoft Edge (currently under store review on Chrome and Firefox).";
}

export function extensionInstallGuide(lang: "fr" | "en"): string {
  return lang === "fr"
    ? "L’extension officielle Career Studio capture une offre d’emploi en 1 clic depuis l’onglet actif et lance l’analyse d’adéquation avec votre profil, sans copier-coller et sans suivi en arrière-plan. Elle est disponible dès maintenant sur Microsoft Edge (Chrome et Firefox sont en cours de validation). Pour l’installer : ouvrez la fiche Microsoft Edge Add-ons, cliquez sur « Obtenir », épinglez l’icône dans la barre d’outils, puis cliquez dessus depuis n’importe quelle page d’offre."
    : "The official Career Studio extension captures a job offer in 1 click from your active tab and runs a fit analysis against your profile with zero copy-pasting and zero background tracking. It is available now on Microsoft Edge (Chrome and Firefox are currently under store review). To install: open the Microsoft Edge Add-ons listing, click Get, pin the icon to your toolbar, then click it on any job posting.";
}

export function extensionKnowledgeLine(): string {
  return `- Browser extension: live now on Microsoft Edge (${EDGE_STORE_URL}); Chrome Web Store and Firefox Add-ons are currently under review. To install on Edge: open the Edge Add-ons page, click Get, pin the icon, and click it on any job page for 1-click capture and fit analysis.`;
}
