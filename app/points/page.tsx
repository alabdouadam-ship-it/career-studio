import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { accountAccess } from "@/lib/account-access";
import { LanguageControls } from "@/components/preferences";
import { getPublicLaunchPromo } from "@/lib/points/launch-promo";
import { getPublicFullCycleCost, listPublicActivePacks } from "@/lib/points/packs";
import { packValueSummary } from "@/lib/points/catalog";
import { effectivePackPrice, effectivePackValidityDays, formatUsdCents, packDisplayName, packPromoLabel } from "@/lib/points/packs-shared";

export const dynamic = "force-dynamic";

export default async function PointsPage() {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (data.user) {
    if ((await accountAccess(db)) === "account") redirect("/account-suspended");
    redirect("/?view=points");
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
    [text("Candidature complète (analyse + CV + lettre)", "Complete application (analysis + CV + letter)"), "30 pts"],
    [text("Préparer un entretien avec l’IA (service indépendant)", "Prepare for an interview with AI (independent service)"), "10 pts"],
    [text("Compte rendu d’entretien (service indépendant)", "Interview debrief (independent service)"), "5 pts"],
    [text("Extraire un profil depuis un CV importé", "Extract a profile from an imported CV"), text("3/jour · 15/mois gratuits, puis 25 pts", "3/day · 15/month free, then 25 pts")],
    [text("Préparer une expérience depuis un texte", "Prepare an experience from text"), text("30/mois gratuits, puis 5 pts", "30/month free, then 5 pts")],
    [text("Revoir une expérience avec l’IA", "Review an experience with AI"), text("30/mois gratuits, puis 3 pts", "30/month free, then 3 pts")],
    [text("Transcrire et contextualiser un audio (5 min max)", "Transcribe and contextualize audio (up to 5 min)"), text("2 h offertes (300 min max), puis 1 pt / min", "2 h free (300 min max), then 1 pt / min")],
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
                `Offre de lancement : ${promo.promoWelcome} points gratuits pour les ${promo.promoLimit} premiers inscrits (valables ${promo.validityDays} jours) + 2 heures d’enregistrement vocal offertes sans expiration pour bâtir votre profil gratuitement. Une candidature complète (analyse + CV + lettre) coûte 30 points ; la préparation et le compte rendu d’entretien sont des services indépendants. Chaque tranche de 10 points consommés ajoute +5 minutes audio offertes (300 min max). Les fonctions hors IA (profil, vitrine publique, suivi, export PDF/Word) restent toujours gratuites.`,
                `Launch offer: ${promo.promoWelcome} free points for the first ${promo.promoLimit} members (valid for ${promo.validityDays} days) + 2 free hours of voice recording with no expiry to build your profile for free. A complete application (analysis + CV + cover letter) costs 30 points; interview prep and debriefs are separate independent services. Every 10 points spent adds +5 free voice minutes (300 min max). Non-AI features (profile, public showcase, tracking, PDF/Word export) are always free.`,
              )
            : text(
                `À l’ouverture de votre compte, ${promo.standardWelcome} points de bienvenue (valables ${promo.validityDays} jours) et 2 heures d’enregistrement vocal offertes sans expiration sont inclus pour bâtir votre profil et réaliser une candidature complète (30 points : analyse + CV + lettre). Chaque tranche de 10 points consommés ajoute +5 minutes audio offertes (300 min max). Votre profil, votre vitrine publique et vos exports PDF/Word restent toujours gratuits.`,
                `When you create an account, ${promo.standardWelcome} welcome points (valid for ${promo.validityDays} days) and 2 free hours of voice recording with no expiry are included to build your profile and complete a full application (30 points: analysis + CV + cover letter). Every 10 points spent adds +5 free voice minutes (300 min max). Your profile, public showcase, and PDF/Word exports are always free.`,
              )}
        </p>
      </section>

      {packs.length > 0 && (
        <section className="panel">
          <h2>{text("Packs de points disponibles", "Available point packs")}</h2>
          <p>
            {text(
              `Sans abonnement. Chaque pack acheté est valable ${promo.purchasedValidityDays} jours.`,
              `No subscription. Each purchased pack is valid for ${promo.purchasedValidityDays} days.`,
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
