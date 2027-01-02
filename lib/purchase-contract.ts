import { createHash } from "node:crypto";
import { escapeHtml, renderEmailHtml } from "./email-shared.ts";
import { privacyDefaults } from "./privacy-defaults.ts";
import {
  getCheckoutConsentCopy,
  getConsumerMediatorConfig,
  TERMS_VERSION,
  type ConsumerMediatorConfig,
  type WithdrawalPolicyMode,
} from "./legal/terms-config.ts";

export type PurchaseContractSnapshot = {
  schemaVersion: 1;
  purchaseRef: string;
  sessionId: string;
  purchasedAt: string;
  locale: "fr" | "en";
  livemode: boolean;
  termsVersion: string;
  withdrawalPolicyMode: WithdrawalPolicyMode;
  seller: {
    name: string;
    address: string;
    email: string;
    siteUrl: string;
  };
  mediator: ConsumerMediatorConfig;
  pack: {
    id: string;
    name: string;
    basePoints: number;
    bonusPoints: number;
    totalPoints: number;
    baseCents: number;
    finalCents: number;
    currency: string;
    validityDays: number;
    expiresAt: string | null;
    promoSummary: string;
  };
  consents: {
    termsAccepted: boolean;
    termsAcceptedAt: string;
    termsText: string;
    withdrawalWaiverAccepted: boolean;
    withdrawalWaiverAcceptedAt: string | null;
    withdrawalWaiverText: string;
  };
  withdrawalNotice: string;
  supportUrl: string;
  invoiceNote: string;
};

export function makePurchaseRef(sessionId: string): string {
  const hash = createHash("sha256").update(sessionId.trim(), "utf8").digest("hex").slice(0, 10).toUpperCase();
  return `CS-${hash}`;
}

export function formatContractMoney(cents: number, currency: string, locale: "fr" | "en"): string {
  const cur = (currency || "eur").toUpperCase();
  const amount = (cents / 100).toFixed(2);
  if (cur === "EUR") {
    return locale === "fr" ? `${amount.replace(".", ",")} € (EUR)` : `€${amount} (EUR)`;
  }
  return `${amount} ${cur}`;
}

export function buildPurchaseContractSnapshot(args: {
  sessionId: string;
  purchasedAt?: string;
  locale: "fr" | "en";
  livemode: boolean;
  termsVersion?: string;
  withdrawalPolicyMode: WithdrawalPolicyMode;
  pack: {
    id: string;
    name: string;
    basePoints: number;
    bonusPoints: number;
    totalPoints: number;
    baseCents: number;
    finalCents: number;
    currency: string;
    validityDays: number;
    expiresAt?: string | null;
    promoSummary?: string;
  };
  termsAcceptedAt: string;
  withdrawalWaiverAccepted: boolean;
  withdrawalWaiverAcceptedAt: string | null;
  env?: Record<string, string | undefined>;
}): PurchaseContractSnapshot {
  const locale = args.locale === "en" ? "en" : "fr";
  const termsVersion = args.termsVersion?.trim() || TERMS_VERSION;
  const env = args.env ?? {};
  const consentCopy = getCheckoutConsentCopy(locale, args.withdrawalPolicyMode, termsVersion);
  const siteUrl = (env.SITE_URL?.trim() || privacyDefaults.siteUrl).replace(/\/$/, "");
  const contactEmail = env.PRIVACY_CONTACT_EMAIL?.trim() || privacyDefaults.contactEmail;
  const sellerName = env.PRIVACY_CONTROLLER_NAME?.trim() || privacyDefaults.controllerName[locale];
  const sellerAddress = env.PRIVACY_CONTROLLER_ADDRESS?.trim() || privacyDefaults.controllerAddress[locale];
  const mediator = getConsumerMediatorConfig(env);

  const invoiceNote =
    locale === "fr"
      ? "Ce document constitue votre confirmation de contrat sur support durable (art. L221-13 du Code de la consommation). La facture Stripe distincte est émise séparément par Stripe."
      : "This document is your durable-medium contract confirmation (French Consumer Code, art. L221-13). The separate Stripe invoice is issued independently by Stripe.";

  return {
    schemaVersion: 1,
    purchaseRef: makePurchaseRef(args.sessionId),
    sessionId: args.sessionId,
    purchasedAt: args.purchasedAt ?? new Date().toISOString(),
    locale,
    livemode: Boolean(args.livemode),
    termsVersion,
    withdrawalPolicyMode: args.withdrawalPolicyMode,
    seller: {
      name: sellerName,
      address: sellerAddress,
      email: contactEmail,
      siteUrl,
    },
    mediator,
    pack: {
      id: args.pack.id,
      name: args.pack.name,
      basePoints: args.pack.basePoints,
      bonusPoints: args.pack.bonusPoints,
      totalPoints: args.pack.totalPoints,
      baseCents: args.pack.baseCents,
      finalCents: args.pack.finalCents,
      currency: (args.pack.currency || "eur").toLowerCase(),
      validityDays: args.pack.validityDays,
      expiresAt: args.pack.expiresAt ?? null,
      promoSummary: args.pack.promoSummary ?? "",
    },
    consents: {
      termsAccepted: true,
      termsAcceptedAt: args.termsAcceptedAt,
      termsText: consentCopy.termsLabel,
      withdrawalWaiverAccepted: args.withdrawalWaiverAccepted,
      withdrawalWaiverAcceptedAt: args.withdrawalWaiverAcceptedAt,
      withdrawalWaiverText: consentCopy.waiverLabel,
    },
    withdrawalNotice: consentCopy.withdrawalNotice,
    supportUrl: `${siteUrl}/support`,
    invoiceNote,
  };
}

export function renderPurchaseConfirmationEmail(snapshot: PurchaseContractSnapshot): {
  subject: string;
  text: string;
  html: string;
} {
  const fr = snapshot.locale !== "en";
  const priceLabel = formatContractMoney(snapshot.pack.finalCents, snapshot.pack.currency, snapshot.locale);
  const modeSuffix = snapshot.livemode ? "" : fr ? " (Mode test)" : " (Test mode)";
  const purchasedDate = new Date(snapshot.purchasedAt).toLocaleString(fr ? "fr-FR" : "en-GB", {
    timeZone: "Europe/Paris",
  });
  const expiryLine = snapshot.pack.expiresAt
    ? fr
      ? `• Validité du lot : ${snapshot.pack.validityDays} jours (jusqu’au ${new Date(snapshot.pack.expiresAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })})`
      : `• Lot validity: ${snapshot.pack.validityDays} days (until ${new Date(snapshot.pack.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })})`
    : fr
      ? `• Validité du lot : ${snapshot.pack.validityDays} jours`
      : `• Lot validity: ${snapshot.pack.validityDays} days`;

  const pointsBreakdown =
    snapshot.pack.bonusPoints > 0
      ? fr
        ? `• Crédits ajoutés : +${snapshot.pack.totalPoints} points (${snapshot.pack.basePoints} points de base + ${snapshot.pack.bonusPoints} points offerts)`
        : `• Credits added: +${snapshot.pack.totalPoints} points (${snapshot.pack.basePoints} base points + ${snapshot.pack.bonusPoints} bonus points)`
      : fr
        ? `• Crédits ajoutés : +${snapshot.pack.totalPoints} points`
        : `• Credits added: +${snapshot.pack.totalPoints} points`;

  const mediatorLines = snapshot.mediator.configured
    ? [
        fr ? "Médiation de la consommation :" : "Consumer mediation:",
        `• ${snapshot.mediator.name}`,
        ...(snapshot.mediator.address ? [`• ${snapshot.mediator.address}`] : []),
        ...(snapshot.mediator.url ? [`• ${snapshot.mediator.url}`] : []),
        ...(snapshot.mediator.email ? [`• ${snapshot.mediator.email}`] : []),
      ]
    : [
        fr
          ? "Réclamations & médiation : contactez d’abord l’Assistance pour une solution amiable."
          : "Claims & mediation: please contact Support first to seek an amicable resolution.",
      ];

  const receiptUrl = `${snapshot.seller.siteUrl}/api/points/receipt?sessionId=${encodeURIComponent(snapshot.sessionId)}&download=1`;
  const pointsUrl = `${snapshot.seller.siteUrl}/?view=points`;

  const bodyLines = [
    fr
      ? `Merci pour votre commande sur Career Studio. Conservez cet e-mail comme confirmation durable de votre contrat.`
      : `Thank you for your order on Career Studio. Keep this email as your durable contract confirmation.`,
    "",
    fr ? "Récapitulatif de la commande :" : "Order summary:",
    fr ? `• Référence : ${snapshot.purchaseRef}` : `• Reference: ${snapshot.purchaseRef}`,
    fr ? `• Date (Europe/Paris) : ${purchasedDate}` : `• Date (Europe/Paris): ${purchasedDate}`,
    fr ? `• Pack : ${snapshot.pack.name}` : `• Pack: ${snapshot.pack.name}`,
    pointsBreakdown,
    expiryLine,
    fr ? `• Montant réglé : ${priceLabel}${modeSuffix}` : `• Amount paid: ${priceLabel}${modeSuffix}`,
    "",
    fr ? "Consentements enregistrés :" : "Recorded consents:",
    `• [✓] ${snapshot.consents.termsText} (${snapshot.consents.termsAcceptedAt})`,
    ...(snapshot.consents.withdrawalWaiverAccepted
      ? [`• [✓] ${snapshot.consents.withdrawalWaiverText} (${snapshot.consents.withdrawalWaiverAcceptedAt ?? snapshot.consents.termsAcceptedAt})`]
      : []),
    "",
    fr ? "Droit de rétractation et remboursement :" : "Right of withdrawal and refunds:",
    snapshot.withdrawalNotice,
    "",
    fr ? "Vendeur :" : "Seller:",
    `• ${snapshot.seller.name}`,
    `• ${snapshot.seller.address}`,
    `• ${snapshot.seller.email} · ${snapshot.supportUrl}`,
    ...mediatorLines,
    "",
    snapshot.invoiceNote,
    fr ? `Télécharger une copie archivée : ${receiptUrl}` : `Download archived copy: ${receiptUrl}`,
  ];

  const body = bodyLines.join("\n");
  const subject = fr
    ? `Confirmation de contrat ${snapshot.purchaseRef} — +${snapshot.pack.totalPoints} points Career Studio${modeSuffix}`
    : `Contract confirmation ${snapshot.purchaseRef} — +${snapshot.pack.totalPoints} Career Studio points${modeSuffix}`;

  const html = renderEmailHtml({
    title: fr
      ? `Confirmation d’achat ${snapshot.purchaseRef} (+${snapshot.pack.totalPoints} pts)`
      : `Purchase confirmation ${snapshot.purchaseRef} (+${snapshot.pack.totalPoints} pts)`,
    body,
    ctaUrl: pointsUrl,
    ctaLabel: fr ? "Accéder à mes points" : "Open my points",
    footer: `${snapshot.seller.name} · ${snapshot.seller.email} · Terms ${snapshot.termsVersion}`,
  });

  return {
    subject,
    text: `${body}\n\n${pointsUrl}`,
    html,
  };
}

export function renderDurableReceiptHtml(snapshot: PurchaseContractSnapshot): string {
  const fr = snapshot.locale !== "en";
  const priceLabel = formatContractMoney(snapshot.pack.finalCents, snapshot.pack.currency, snapshot.locale);
  const basePriceLabel = formatContractMoney(snapshot.pack.baseCents, snapshot.pack.currency, snapshot.locale);
  const modeLabel = snapshot.livemode ? "" : fr ? " (Mode test)" : " (Test mode)";
  const purchasedDate = new Date(snapshot.purchasedAt).toLocaleString(fr ? "fr-FR" : "en-GB", {
    timeZone: "Europe/Paris",
  });
  const expiryDate = snapshot.pack.expiresAt
    ? new Date(snapshot.pack.expiresAt).toLocaleDateString(fr ? "fr-FR" : "en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : null;

  const mediatorBlock = snapshot.mediator.configured
    ? `<p><strong>${escapeHtml(fr ? "Médiateur de la consommation" : "Consumer mediator")}:</strong> ${escapeHtml(snapshot.mediator.name)}${snapshot.mediator.address ? ` — ${escapeHtml(snapshot.mediator.address)}` : ""}${snapshot.mediator.url ? ` — <a href="${escapeHtml(snapshot.mediator.url)}">${escapeHtml(snapshot.mediator.url)}</a>` : ""}${snapshot.mediator.email ? ` — ${escapeHtml(snapshot.mediator.email)}` : ""}</p>`
    : `<p>${escapeHtml(fr ? "En cas de réclamation, contactez d’abord l’Assistance afin de rechercher une solution amiable." : "In the event of a dispute, please contact Support first to seek an amicable resolution.")}</p>`;

  return `<!doctype html>
<html lang="${snapshot.locale}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(fr ? `Confirmation de contrat ${snapshot.purchaseRef}` : `Contract confirmation ${snapshot.purchaseRef}`)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 24px; line-height: 1.55; }
    .doc { max-width: 720px; margin: 0 auto; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 12px; padding: 28px; }
    h1 { margin: 0 0 6px; font-size: 22px; color: #065f46; }
    h2 { margin: 22px 0 8px; font-size: 16px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    .meta { color: #475569; font-size: 13px; margin: 0 0 18px; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0; }
    th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
    th { color: #475569; width: 38%; font-weight: 600; }
    .note { background: #f1f5f9; border-left: 3px solid #065f46; padding: 10px 14px; font-size: 13px; margin-top: 16px; }
    ul { padding-left: 20px; }
    @media print { body { background: #fff; padding: 0; } .doc { border: none; } }
  </style>
</head>
<body>
  <main class="doc">
    <h1>${escapeHtml(fr ? "Career Studio — Confirmation de contrat" : "Career Studio — Contract Confirmation")}${escapeHtml(modeLabel)}</h1>
    <p class="meta">${escapeHtml(fr ? "Référence" : "Reference")}: <strong>${escapeHtml(snapshot.purchaseRef)}</strong> · ${escapeHtml(purchasedDate)} (Europe/Paris) · ${escapeHtml(fr ? "Version des conditions" : "Terms version")}: <strong>${escapeHtml(snapshot.termsVersion)}</strong></p>

    <h2>${escapeHtml(fr ? "Détail de la commande" : "Order details")}</h2>
    <table>
      <tr><th>${escapeHtml(fr ? "Pack" : "Pack")}</th><td>${escapeHtml(snapshot.pack.name)} (${escapeHtml(snapshot.pack.id)})</td></tr>
      <tr><th>${escapeHtml(fr ? "Points crédités" : "Credited points")}</th><td><strong>+${snapshot.pack.totalPoints}</strong>${snapshot.pack.bonusPoints > 0 ? ` (${snapshot.pack.basePoints} + ${snapshot.pack.bonusPoints} ${escapeHtml(fr ? "offerts" : "bonus")})` : ""}</td></tr>
      <tr><th>${escapeHtml(fr ? "Montant réglé" : "Amount paid")}</th><td><strong>${escapeHtml(priceLabel)}</strong>${snapshot.pack.baseCents !== snapshot.pack.finalCents ? ` (${escapeHtml(fr ? "prix standard" : "standard price")}: ${escapeHtml(basePriceLabel)})` : ""}</td></tr>
      <tr><th>${escapeHtml(fr ? "Validité du lot" : "Lot validity")}</th><td>${snapshot.pack.validityDays} ${escapeHtml(fr ? "jours" : "days")}${expiryDate ? ` — ${escapeHtml(fr ? "jusqu’au" : "until")} ${escapeHtml(expiryDate)}` : ""}</td></tr>
    </table>

    <h2>${escapeHtml(fr ? "Consentements enregistrés" : "Recorded consents")}</h2>
    <ul>
      <li>[✓] ${escapeHtml(snapshot.consents.termsText)} — <code>${escapeHtml(snapshot.consents.termsAcceptedAt)}</code></li>
      ${snapshot.consents.withdrawalWaiverAccepted ? `<li>[✓] ${escapeHtml(snapshot.consents.withdrawalWaiverText)} — <code>${escapeHtml(snapshot.consents.withdrawalWaiverAcceptedAt ?? snapshot.consents.termsAcceptedAt)}</code></li>` : ""}
    </ul>

    <h2>${escapeHtml(fr ? "Droit de rétractation et remboursement" : "Right of withdrawal and refunds")}</h2>
    <p>${escapeHtml(snapshot.withdrawalNotice)}</p>

    <h2>${escapeHtml(fr ? "Identité du vendeur et contact" : "Seller identity and contact")}</h2>
    <p><strong>${escapeHtml(snapshot.seller.name)}</strong><br/>${escapeHtml(snapshot.seller.address)}<br/>${escapeHtml(snapshot.seller.email)} · ${escapeHtml(snapshot.supportUrl)}</p>
    ${mediatorBlock}

    <div class="note">${escapeHtml(snapshot.invoiceNote)}</div>
  </main>
</body>
</html>`;
}
