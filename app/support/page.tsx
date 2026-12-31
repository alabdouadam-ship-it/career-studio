import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { accountKind } from "@/lib/account-kind";
import { accountAccess } from "@/lib/account-access";
import { privacyDefaults } from "@/lib/privacy-defaults";
import { LanguageControls } from "@/components/preferences";
import { SupportHelpCenter } from "@/components/support-help-center";

export const dynamic = "force-dynamic";

export default async function SupportPage({
  searchParams,
}: {
  searchParams: Promise<{ request?: string; purpose?: string; exchange?: string }>;
}) {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (data.user) {
    if ((await accountAccess(db)) === "account") redirect("/account-suspended");
    const params = await searchParams;
    const query = new URLSearchParams({ view: "support" });
    for (const key of ["request", "purpose", "exchange"] as const) {
      if (typeof params[key] === "string") query.set(key, params[key]);
    }
    redirect(((await accountKind(db)) === "recruiter" ? "/recruiter" : "/") + "?" + query);
  }

  const fr = (await cookies()).get("career-locale")?.value !== "en";
  const text = (a: string, b: string) => (fr ? a : b);
  const contact = process.env.PRIVACY_CONTACT_EMAIL?.trim() || privacyDefaults.contactEmail;

  return (
    <main className="privacy-page">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <Link href="/">← Career Studio</Link>
        <LanguageControls />
      </div>

      <SupportHelpCenter authenticated={false} contactEmail={contact} />

      <section className="panel">
        <h2>{text("Contacter l’équipe par e-mail", "Contact us by email")}</h2>
        <p>
          {text(
            "Écrivez-nous directement à l’adresse suivante (accessible sans compte) :",
            "Write to us directly at the address below (no account required):",
          )}
        </p>
        <p>
          <a href={`mailto:${contact}`}><strong>{contact}</strong></a>
        </p>
      </section>

      <section className="panel">
        <h2>{text("Vous avez déjà un compte ?", "Already have an account?")}</h2>
        <p>
          {text(
            "Connectez-vous pour envoyer une demande suivie directement depuis votre espace et consulter nos réponses.",
            "Sign in to submit a tracked support request directly from your workspace and read replies.",
          )}
        </p>
        <nav className="settings-actions" aria-label={text("Actions d’assistance", "Support actions")}>
          <Link className="button button-primary" href="/login#connexion">
            {text("Se connecter", "Sign in")}
          </Link>
          <Link className="button button-outline" href="/privacy/rights">
            {text("Mes données et mes droits", "My data and rights")}
          </Link>
        </nav>
      </section>
    </main>
  );
}
