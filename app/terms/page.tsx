import Link from "next/link";
import { privacyDefaults } from "@/lib/privacy-defaults";
import { cookies } from "next/headers";
import { LanguageControls } from "@/components/preferences";
import { getPublicLaunchPromo } from "@/lib/points/launch-promo";
import {
  getConsumerMediatorConfig,
  getWithdrawalPolicyMode,
  TERMS_EFFECTIVE_DATE,
  TERMS_VERSION,
} from "@/lib/legal/terms-config";

export const dynamic = "force-dynamic";

export default async function TermsPage() {
  const fr = (await cookies()).get("career-locale")?.value !== "en";
  const locale = fr ? "fr" : "en";
  const text = (a: string, b: string) => (fr ? a : b);
  const contact = process.env.PRIVACY_CONTACT_EMAIL?.trim() || privacyDefaults.contactEmail;
  const promo = await getPublicLaunchPromo();
  const withdrawalMode = getWithdrawalPolicyMode(process.env);
  const mediator = getConsumerMediatorConfig(process.env);

  const sections: Array<[string, string]> = [
    [
      text("1. Objet et accès au service (18+)", "1. Purpose and access (18+)"),
      text(
        "Career Studio est une plateforme d’aide à la préparation de parcours professionnel, d’analyse d’offres d’emploi, de génération de CV/lettres de motivation et de suivi de candidatures. L’accès au service est réservé aux personnes physiques âgées d’au moins 18 ans. L’utilisation de la plateforme vaut acceptation des présentes Conditions Générales d’Utilisation (CGU).",
        "Career Studio is a platform for organizing career profiles, analyzing job offers, preparing tailored CVs and cover letters, and tracking applications. Access is restricted to individuals aged 18 and over. Using the platform constitutes acceptance of these Terms of Use.",
      ),
    ],
    [
      text("2. Compte utilisateur et sécurité", "2. User account and security"),
      text(
        "L’authentification s’effectue via Google (OAuth via Supabase). Chaque compte est personnel. L’utilisateur s’engage à fournir des informations exactes et à ne pas détourner le service (automatisation abusive, extraction non autorisée, contournement des quotas ou contenus illicites). L’éditeur se réserve le droit de suspendre un compte en cas de violation manifeste des présentes CGU.",
        "Authentication is handled via Google (OAuth through Supabase). Each account is personal. Users agree to provide accurate information and refrain from misuse (abusive automation, unauthorized scraping, quota bypass, or unlawful content). The operator reserves the right to suspend accounts in case of material breach of these Terms.",
      ),
    ],
    [
      text("3. Utilisation de l’IA et responsabilité", "3. AI features and user responsibility"),
      text(
        "Les scores d’adéquation, suggestions de rédaction, transcriptions vocales et documents générés par l’IA sont des outils d’aide à la décision. Ils peuvent comporter des imprécisions. L’utilisateur demeure seul responsable de la vérification, de la véracité et de l’envoi de ses CV, lettres et candidatures. Career Studio n’offre aucune garantie de résultat ni de recrutement.",
        "Fit scores, wording suggestions, voice transcripts, and AI-generated documents are decision-support tools and may contain inaccuracies. Users remain solely responsible for reviewing, verifying, and sending their CVs, cover letters, and applications. Career Studio does not guarantee interviews or employment outcomes.",
      ),
    ],
    [
      text("4. Système de points, conditions de vente et droit de rétractation", "4. Points system, terms of sale and right of withdrawal"),
      withdrawalMode === "withdrawal_14_days"
        ? text(
            `L’inscription inclut un solde de points de bienvenue valable ${promo.validityDays} jours selon l’offre affichée sur la page Points. Le coût en points de chaque action IA est indiqué avant confirmation. Les packs de points sont proposés en paiement unique sécurisé via Stripe, sans abonnement, crédités immédiatement après confirmation du paiement et valables ${promo.purchasedValidityDays} jours à compter de l’achat. Les fonctions hors IA (profil, modification manuelle, export PDF/Word, partage) restent toujours gratuites. Une confirmation de contrat sur support durable (art. L221-13 du Code de la consommation) est adressée par e-mail et téléchargeable depuis l’espace Points, indépendamment de la facture Stripe. Conformément à l’article L221-18 du Code de la consommation, vous disposez d’un délai de rétractation de 14 jours à compter de la commande, avec déduction proportionnelle des services déjà consommés sur votre demande expresse (via l’Assistance). Un remboursement demeure également garanti en cas d’erreur technique, de double facturation ou de paiement non crédité.`,
            `Registration includes a welcome points balance valid for ${promo.validityDays} days as displayed on the Points page. The point cost of each AI action is shown before confirmation. Point packs are offered as one-time secure payments via Stripe with no subscription, credited immediately upon payment confirmation, and valid for ${promo.purchasedValidityDays} days from purchase. Non-AI features (profile, manual editing, PDF/Word export, sharing) always remain free. A durable-medium contract confirmation (French Consumer Code, art. L221-13) is emailed and downloadable from your Points space, separately from the Stripe invoice. Under Article L221-18 of the French Consumer Code, you have a 14-day right of withdrawal from order confirmation, subject to pro-rata deduction for services already consumed at your express request (via Support). Refunds also remain guaranteed in the event of a technical error, duplicate charge, or uncredited payment.`,
          )
        : text(
            `L’inscription inclut un solde de points de bienvenue valable ${promo.validityDays} jours selon l’offre affichée sur la page Points. Le coût en points de chaque action IA est indiqué avant confirmation. Les packs de points sont proposés en paiement unique sécurisé via Stripe, sans abonnement, crédités immédiatement après confirmation du paiement et valables ${promo.purchasedValidityDays} jours à compter de l’achat. Les fonctions hors IA (profil, modification manuelle, export PDF/Word, partage) restent toujours gratuites. Une confirmation de contrat sur support durable (art. L221-13 du Code de la consommation) est adressée par e-mail et téléchargeable depuis l’espace Points, indépendamment de la facture Stripe. Conformément aux articles L221-18 et L221-28 (13°) du Code de la consommation, les packs de points constituent un contenu numérique non fourni sur un support matériel dont l’exécution commence immédiatement après paiement : avant de valider votre achat, vous donnez votre accord préalable exprès pour cette mise à disposition immédiate et reconnaissez expressément renoncer à votre droit de rétractation de 14 jours (consentement horodaté sur la transaction). Un remboursement demeure toutefois garanti en cas d’erreur technique, de double facturation ou de paiement non crédité (via l’Assistance).`,
            `Registration includes a welcome points balance valid for ${promo.validityDays} days as displayed on the Points page. The point cost of each AI action is shown before confirmation. Point packs are offered as one-time secure payments via Stripe with no subscription, credited immediately upon payment confirmation, and valid for ${promo.purchasedValidityDays} days from purchase. Non-AI features (profile, manual editing, PDF/Word export, sharing) always remain free. A durable-medium contract confirmation (French Consumer Code, art. L221-13) is emailed and downloadable from your Points space, separately from the Stripe invoice. Under Articles L221-18 and L221-28 (13°) of the French Consumer Code, point packs constitute digital content not supplied on a tangible medium delivered immediately upon payment: before checkout, you give your prior express consent to immediate delivery and expressly acknowledge waiving your 14-day right of withdrawal (timestamped on the transaction). Refunds remain guaranteed in the event of a technical error, duplicate charge, or uncredited payment (via Support).`,
          ),
    ],
    [
      text("5. Propriété intellectuelle", "5. Intellectual property"),
      text(
        "L’utilisateur conserve l’entière propriété intellectuelle de ses données de carrière, CV, lettres et textes saisis. Il concède à l’éditeur le seul droit technique de les traiter pour fournir le service. La marque Career Studio, le code source, l’interface et les modèles de mise en page demeurent la propriété exclusive de l’éditeur.",
        "Users retain full intellectual property rights over their career data, CVs, cover letters, and uploaded text, granting the operator only the technical right to process them to deliver the service. The Career Studio brand, source code, interface, and layout templates remain the exclusive property of the operator.",
      ),
    ],
    [
      text("6. Partage externe et vitrines", "6. External sharing and showcases"),
      text(
        "Votre espace démarre en privé. Tout partage de CV, de lettre ou de vitrine professionnelle via lien externe requiert votre action explicite. Vous pouvez désactiver un lien à tout moment ; cette désactivation bloque tout nouvel accès mais ne peut rappeler les copies déjà téléchargées par des tiers.",
        "Your workspace starts private. Sharing any CV, letter, or professional showcase via an external link requires your explicit action. You can revoke a link at any time; revocation prevents new views but cannot recall copies already downloaded by recipients.",
      ),
    ],
    [
      text("7. Données personnelles, médiation et droit applicable", "7. Personal data, mediation and governing law"),
      mediator.configured
        ? text(
            `Le traitement des données personnelles est détaillé dans la page Confidentialité (conforme au RGPD). Vous pouvez exporter vos données ou demander la suppression de votre compte à tout moment depuis votre espace. En cas de réclamation liée à un achat, contactez d’abord l’Assistance afin de rechercher une solution amiable. Conformément à l’article L612-1 du Code de la consommation, vous pouvez ensuite recourir gratuitement au médiateur de la consommation désigné : ${mediator.name}${mediator.address ? ` — ${mediator.address}` : ""}${mediator.email ? ` — ${mediator.email}` : ""}${mediator.url ? ` — ${mediator.url}` : ""}. Les présentes CGU sont régies par le droit français ; à défaut de résolution amiable, les tribunaux français compétents seront saisis.`,
            `Personal data processing is detailed on the Privacy page (GDPR compliant). You may export your data or request account deletion at any time from your workspace. In the event of a purchase dispute, please contact Support first to seek an amicable resolution. Under Article L612-1 of the French Consumer Code, you may then use our designated consumer mediator free of charge: ${mediator.name}${mediator.address ? ` — ${mediator.address}` : ""}${mediator.email ? ` — ${mediator.email}` : ""}${mediator.url ? ` — ${mediator.url}` : ""}. These Terms are governed by French law; failing amicable resolution, competent French courts shall have jurisdiction.`,
          )
        : text(
            "Le traitement des données personnelles est détaillé dans la page Confidentialité (conforme au RGPD). Vous pouvez exporter vos données ou demander la suppression de votre compte à tout moment depuis votre espace. En cas de réclamation liée à un achat, contactez d’abord l’Assistance afin de rechercher une solution amiable ; conformément à l’article L612-1 du Code de la consommation, les coordonnées du médiateur de la consommation agréé seront publiées ici avant toute ouverture commerciale payante. Les présentes CGU sont régies par le droit français ; à défaut de résolution amiable, les tribunaux français compétents seront saisis.",
            "Personal data processing is detailed on the Privacy page (GDPR compliant). You may export your data or request account deletion at any time from your workspace. In the event of a purchase dispute, please contact Support first to seek an amicable resolution; under Article L612-1 of the French Consumer Code, the designated consumer mediator’s contact details will be published here prior to commercial paid sales. These Terms are governed by French law; failing amicable resolution, competent French courts shall have jurisdiction.",
          ),
    ],
  ];

  return (
    <main className="privacy-page">
      <Link href="/">← Career Studio</Link>
      <LanguageControls />
      <h1>{text("Conditions Générales d’Utilisation (CGU)", "Terms of Use")}</h1>
      <p>
        {text(
          `En vigueur au ${TERMS_EFFECTIVE_DATE.fr} · Version ${TERMS_VERSION}.`,
          `Effective as of ${TERMS_EFFECTIVE_DATE.en} · Version ${TERMS_VERSION}.`,
        )}
      </p>

      <section className="panel">
        <h2>{text("Mentions légales — Éditeur & Hébergement", "Legal Notice — Operator & Hosting")}</h2>
        <p><strong>{process.env.PRIVACY_CONTROLLER_NAME || privacyDefaults.controllerName[locale]}</strong></p>
        <p>{process.env.PRIVACY_CONTROLLER_ADDRESS || privacyDefaults.controllerAddress[locale]}</p>
        <p>
          {text("Contact : ", "Contact: ")}
          <a href={`mailto:${contact}`}>{contact}</a>
        </p>
        <p>
          {text("Service : ", "Service URL: ")}
          {process.env.SITE_URL?.trim() || privacyDefaults.siteUrl}
        </p>
        <p>{process.env.PRIVACY_HOSTING_DETAILS || privacyDefaults.hosting[locale]}</p>
      </section>

      {sections.map(([title, body]) => (
        <section className="panel" key={title}>
          <h2>{title}</h2>
          <p>{body}</p>
        </section>
      ))}

      <nav className="settings-actions" aria-label={text("Liens utiles", "Useful links")}>
        <Link className="button button-outline" href="/points">{text("Points et tarifs", "Points and pricing")}</Link>
        <Link className="button button-outline" href="/privacy">{text("Confidentialité", "Privacy")}</Link>
        <Link className="button button-outline" href="/support">{text("Assistance", "Support")}</Link>
      </nav>
    </main>
  );
}
