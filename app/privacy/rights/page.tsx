import Link from "next/link";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { PrivacyRights } from "@/components/privacy-rights";
import { privacyDefaults } from "@/lib/privacy-defaults";
import { LanguageControls } from "@/components/preferences";

export const dynamic = "force-dynamic";

export default async function RightsPage() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (user) return <PrivacyRights />;

  const fr = (await cookies()).get("career-locale")?.value !== "en";
  const text = (a: string, b: string) => (fr ? a : b);
  const contact = process.env.PRIVACY_CONTACT_EMAIL?.trim() || privacyDefaults.contactEmail;

  return (
    <main className="privacy-page">
      <Link href="/">← Career Studio</Link>
      <LanguageControls />
      <h1>{text("Mes données et mes droits (RGPD)", "My data and rights (GDPR)")}</h1>
      <p>
        {text(
          "Conformément au RGPD, vous disposez d’un droit d’accès, de rectification, d’effacement, de limitation, d’opposition et de portabilité sur vos données personnelles.",
          "Under GDPR, you have the right to access, rectify, erase, restrict, object to, and export your personal data.",
        )}
      </p>

      <section className="panel">
        <h2>{text("Option 1 — Depuis votre compte Career Studio", "Option 1 — From your Career Studio account")}</h2>
        <p>
          {text(
            "Connectez-vous pour exporter instantanément vos données au format JSON, vider votre espace ou demander la suppression de votre compte.",
            "Sign in to instantly export your data as JSON, clear your workspace, or request full account deletion.",
          )}
        </p>
        <p>
          <Link className="button button-primary" href="/login#connexion">
            {text("Se connecter pour gérer mes données", "Sign in to manage my data")}
          </Link>
        </p>
      </section>

      <section className="panel">
        <h2>{text("Option 2 — Demande directe par e-mail (sans compte)", "Option 2 — Direct email request (no account required)")}</h2>
        <p>
          {text(
            "Si vous n’avez pas de compte ou ne pouvez pas vous connecter, envoyez votre demande directement au responsable du traitement :",
            "If you do not have an account or cannot sign in, send your request directly to the data controller:",
          )}
        </p>
        <p>
          <a href={`mailto:${contact}?subject=${encodeURIComponent(text("Demande RGPD — Career Studio", "GDPR Request — Career Studio"))}`}>
            <strong>{contact}</strong>
          </a>
        </p>
        <p>
          {text(
            "Nous répondons dans un délai maximal d’un mois. Vous pouvez également saisir la CNIL à tout moment.",
            "We respond within one month. You may also lodge a complaint with CNIL or your local EU supervisory authority.",
          )}
        </p>
      </section>

      <nav className="settings-actions" aria-label={text("Liens confidentialité", "Privacy links")}>
        <Link className="button button-outline" href="/privacy">
          {text("Politique de confidentialité", "Privacy policy")}
        </Link>
        <a className="button button-outline" href="https://www.cnil.fr/fr/adresser-une-plainte" target="_blank" rel="noopener noreferrer">
          {text("Saisir la CNIL", "Lodge a complaint with CNIL")}
        </a>
      </nav>
    </main>
  );
}
