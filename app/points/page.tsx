import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { accountKind } from "@/lib/account-kind";
import { accountAccess } from "@/lib/account-access";
import { LanguageControls } from "@/components/preferences";
import { getPublicLaunchPromo } from "@/lib/points/launch-promo";
import { getPublicFullCycleCost, listPublicActivePacks } from "@/lib/points/packs";
import { packFreeVoiceMinutes, packValueSummary } from "@/lib/points/catalog";
import { effectivePackPrice, effectivePackValidityDays, formatUsdCents, packDisplayName, packPromoLabel } from "@/lib/points/packs-shared";

export const dynamic = "force-dynamic";

export default async function PointsPage() {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (data.user) {
    if ((await accountAccess(db)) === "account") redirect("/account-suspended");
    redirect(((await accountKind(db)) === "recruiter" ? "/recruiter" : "/") + "?view=points");
  }

  const fr = (await cookies()).get("career-locale")?.value !== "en";
  const locale = fr ? "fr" : "en";
  const text = (a: string, b: string) => (fr ? a : b);
  const [promo, packs, fullCycleCost] = await Promise.all([
    getPublicLaunchPromo(),
    listPublicActivePacks(),
    getPublicFullCycleCost(),
  ]);

  const costs: Array<[string, string]> = [
    [text("Analyser l’adéquation d’une offre d’emploi", "Analyze fit against a job offer"), "10 pts"],
    [text("Générer ou adapter un CV ciblé", "Generate or tailor a CV"), "10 pts"],
    [text("Générer une lettre de motivation personnalisée", "Generate a tailored cover letter"), "10 pts"],
    [text("Préparer un entretien avec l’IA", "Prepare for an interview with AI"), "10 pts"],
    [text("Extraire un profil depuis un CV importé", "Extract a profile from an imported CV"), "10 pts"],
    [text("Structurer une expérience depuis un texte", "Structure an experience from text"), "5 pts"],
    [text("Transcrire et contextualiser un audio (5 min max)", "Transcribe and contextualize audio (up to 5 min)"), text("Gratuit (30 min incluses) puis 5 pts", "Free (30 min included), then 5 pts")],
    [text("Revoir la formulation d’une expérience", "Review an experience description"), "3 pts"],
  ];

  return (
    <main className="privacy-page">
      <Link href="/">← Career Studio</Link>
      <LanguageControls />
      <h1>{text("Points et tarifs", "Points and pricing")}</h1>
      <p>
        {text(
          "Career Studio fonctionne avec un système de points transparent : le coût de chaque action IA est affiché avant confirmation. Aucun abonnement imposé au lancement.",
          "Career Studio uses a transparent points system: the cost of every AI action is shown before you confirm. No mandatory subscription at launch.",
        )}
      </p>

      <section className="panel">
        <h2>{promo.active ? text("Offre de lancement — Points et minutes audio offerts", "Launch offer — Free points and voice minutes") : text("Points et minutes audio de bienvenue", "Welcome points and voice minutes")}</h2>
        <p>
          {promo.active
            ? text(
                `Offre de lancement : ${promo.promoWelcome} points gratuits pour les ${promo.promoLimit} premiers inscrits (valables ${promo.validityDays} jours) + 30 minutes d’enregistrement vocal offertes pour bâtir votre profil et tester l’analyse d’offres, la génération de CV/lettres et la préparation d’entretiens. Chaque achat de pack ajoute également +1 minute audio offerte par tranche de 10 points achetés. Les fonctions hors IA (profil, vitrine publique, suivi, export PDF/Word) restent toujours gratuites.`,
                `Launch offer: ${promo.promoWelcome} free points for the first ${promo.promoLimit} members (valid for ${promo.validityDays} days) + 30 free voice minutes to build your profile and try job-fit analysis, CV/letter generation, and interview prep. Every point pack purchase also adds +1 free voice minute per 10 purchased points. Non-AI features (profile, public showcase, tracking, PDF/Word export) are always free.`,
              )
            : text(
                `À l’ouverture de votre compte, ${promo.standardWelcome} points de bienvenue (valables ${promo.validityDays} jours) et 30 minutes d’enregistrement vocal offertes sont inclus pour importer votre CV, analyser une offre et générer votre premier CV personnalisé. Chaque achat de pack ajoute +1 minute audio offerte par tranche de 10 points achetés. Votre profil, votre vitrine publique et vos exports PDF/Word restent toujours gratuits.`,
                `When you create an account, ${promo.standardWelcome} welcome points (valid for ${promo.validityDays} days) and 30 free voice minutes are included to import your CV, analyze a job offer, and generate your first tailored CV. Every point pack purchase adds +1 free voice minute per 10 purchased points. Your profile, public showcase, and PDF/Word exports are always free.`,
              )}
        </p>
      </section>

      {packs.length > 0 && (
        <section className="panel">
          <h2>{text("Packs de points disponibles", "Available point packs")}</h2>
          <p>
            {text(
              `Sans abonnement. Chaque pack acheté est valable ${promo.purchasedValidityDays} jours et inclut +1 minute audio offerte par tranche de 10 points achetés.`,
              `No subscription. Each purchased pack is valid for ${promo.purchasedValidityDays} days and includes +1 free voice minute per 10 purchased points.`,
            )}
          </p>
          <div className="points-packs" style={{ marginTop: 12 }}>
            {packs.map((pack) => {
              const pricing = effectivePackPrice(pack);
              const promoLabel = packPromoLabel(pack, locale);
              const isFeatured = pack.featured ?? pack.id === "medium";
              const cardValidityDays = effectivePackValidityDays(pack, promo.purchasedValidityDays);
              return (
                <article className={`panel points-pack-card ${isFeatured ? "is-featured" : ""}`} key={pack.id}>
                  <div className="points-pack-head">
                    <h3>{packDisplayName(pack, locale)}</h3>
                    {(isFeatured || pricing.hasPromo) && (
                      <div className="points-pack-badges">
                        {isFeatured && (
                          <span className="points-pack-featured-badge">{text("Recommandé", "Recommended")}</span>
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
                    +{packFreeVoiceMinutes(pack.points)} {text("min audio offertes", "free voice min")}
                  </p>
                  <Link className={`button ${isFeatured ? "button-primary" : "button-outline"} points-pack-cta`} href="/login#connexion">
                    {text("Commencer", "Get started")}
                  </Link>
                  <p className="points-pack-validity">
                    {text(`Valable ${cardValidityDays} jours`, `Valid ${cardValidityDays} days`)}
                  </p>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="panel">
        <h2>{text("Barème indicatif des actions IA", "Indicative AI action costs")}</h2>
        <ul>
          {costs.map(([label, pts]) => (
            <li key={label}>
              <strong>{pts}</strong> — {label}
            </li>
          ))}
        </ul>
      </section>

      <nav className="settings-actions" aria-label={text("Actions", "Actions")}>
        <Link className="button button-primary" href="/login#connexion">
          {text("Accéder à mon espace", "Sign in to my workspace")}
        </Link>
        <Link className="button button-outline" href="/terms">
          {text("Conditions d’utilisation", "Terms of use")}
        </Link>
      </nav>
    </main>
  );
}
