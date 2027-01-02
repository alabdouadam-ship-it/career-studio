// Pure legal & pre-checkout consent configuration shared between server and client.
// Consumer mediator details are strictly opt-in via environment variables — never fabricated.

export const TERMS_VERSION = "2027-01-02-v2";

export const TERMS_EFFECTIVE_DATE = {
  fr: "2 janvier 2027",
  en: "2 January 2027",
} as const;

export type WithdrawalPolicyMode = "digital_content_waiver" | "withdrawal_14_days";

export function getWithdrawalPolicyMode(
  env?: Record<string, string | undefined>,
): WithdrawalPolicyMode {
  const raw = env?.TERMS_WITHDRAWAL_MODE?.trim().toLowerCase();
  if (raw === "withdrawal_14_days") return "withdrawal_14_days";
  return "digital_content_waiver";
}

export type ConsumerMediatorConfig = {
  configured: boolean;
  name: string;
  url: string;
  address: string;
  email: string;
};

export function getConsumerMediatorConfig(
  env?: Record<string, string | undefined>,
): ConsumerMediatorConfig {
  const name = env?.CONSUMER_MEDIATOR_NAME?.trim() ?? "";
  const rawUrl = env?.CONSUMER_MEDIATOR_URL?.trim() ?? "";
  const url = /^https:\/\//i.test(rawUrl) ? rawUrl : "";
  const address = env?.CONSUMER_MEDIATOR_ADDRESS?.trim() ?? "";
  const email = env?.CONSUMER_MEDIATOR_EMAIL?.trim() ?? "";
  const configured = Boolean(name && (url || address || email));
  return {
    configured,
    name: configured ? name : "",
    url: configured ? url : "",
    address: configured ? address : "",
    email: configured ? email : "",
  };
}

export type CheckoutConsentCopy = {
  termsLabel: string;
  waiverLabel: string;
  waiverRequired: boolean;
  withdrawalNotice: string;
};

export function getCheckoutConsentCopy(
  locale: "fr" | "en",
  mode: WithdrawalPolicyMode,
  termsVersion: string = TERMS_VERSION,
): CheckoutConsentCopy {
  const fr = locale !== "en";
  if (mode === "withdrawal_14_days") {
    return {
      termsLabel: fr
        ? `J’accepte les Conditions Générales d’Utilisation et de Vente (version ${termsVersion}).`
        : `I accept the Terms of Use and Terms of Sale (version ${termsVersion}).`,
      waiverLabel: fr
        ? "Je demande la mise à disposition immédiate de mes points dès confirmation du paiement et je prends acte des conditions d’exercice du droit de rétractation de 14 jours (prorata des services consommés)."
        : "I request immediate delivery of my points upon payment confirmation and acknowledge the 14-day right of withdrawal rules (pro-rata deduction for consumed services).",
      waiverRequired: false,
      withdrawalNotice: fr
        ? "Vous disposez d’un délai de rétractation de 14 jours à compter de la conclusion du contrat (art. L221-18 du Code de la consommation), avec déduction proportionnelle des services déjà consommés sur votre demande expresse. Contactez l’Assistance pour exercer ce droit."
        : "You have a 14-day right of withdrawal from contract conclusion (French Consumer Code, art. L221-18), with pro-rata deduction for services already consumed at your express request. Contact Support to exercise this right.",
    };
  }
  return {
    termsLabel: fr
      ? `J’accepte les Conditions Générales d’Utilisation et de Vente (version ${termsVersion}).`
      : `I accept the Terms of Use and Terms of Sale (version ${termsVersion}).`,
    waiverLabel: fr
      ? "Je demande expressément la mise à disposition immédiate de mes points dès confirmation du paiement et je reconnais expressément renoncer à mon droit de rétractation de 14 jours (art. L221-28, 13° du Code de la consommation)."
      : "I expressly request immediate delivery of my points upon payment confirmation and expressly acknowledge waiving my 14-day right of withdrawal (French Consumer Code, art. L221-28, 13°).",
    waiverRequired: true,
    withdrawalNotice: fr
      ? "Conformément à l’article L221-28 (13°) du Code de la consommation, l’exécution de ce contenu numérique non fourni sur support matériel commence immédiatement après paiement avec votre accord préalable exprès et votre renonciation expresse au droit de rétractation de 14 jours. Un remboursement demeure garanti en cas d’erreur technique, de double facturation ou de paiement non crédité (via l’Assistance)."
      : "Under Article L221-28 (13°) of the French Consumer Code, delivery of this digital content not supplied on a tangible medium begins immediately after payment with your prior express consent and express waiver of the 14-day right of withdrawal. Refunds remain guaranteed in the event of a technical error, duplicate charge, or uncredited payment (via Support).",
  };
}

export function shouldResetCheckoutConsents(
  prev: { userId?: string; termsVersion?: string },
  next: { userId?: string; termsVersion?: string },
): boolean {
  if (!prev.userId && !prev.termsVersion) return false;
  if (prev.userId !== next.userId) return true;
  if (prev.termsVersion !== next.termsVersion) return true;
  return false;
}
