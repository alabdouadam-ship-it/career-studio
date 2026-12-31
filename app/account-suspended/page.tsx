import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { accountAccess } from "@/lib/account-access";
import { signOut } from "@/app/auth/actions";
import { LanguageControls } from "@/components/preferences";

export default async function SuspendedPage() {
  const client = await createClient();
  const { data } = await client.auth.getUser();
  if (!data.user) redirect("/login");
  if ((await accountAccess(client)) !== "account") redirect("/");
  const deletion = await client.rpc("my_account_deletion");
  const pending = Boolean(deletion.data?.request && !deletion.data.request.cancelled_at);
  const fr = (await cookies()).get("career-locale")?.value !== "en";

  return (
    <main className="privacy-page">
      <header className="public-publication-bar">
        <Link href="/"><strong>Career Studio</strong></Link>
        <LanguageControls compact />
      </header>
      <section className="panel">
        <h1>{pending ? (fr ? "Suppression du compte demandée" : "Account deletion requested") : fr ? "Accès au compte suspendu" : "Account access suspended"}</h1>
        {pending && (
          <p>
            {fr
              ? "Votre espace et vos liens sont bloqués. Ouvrez Mes données et mes droits pour consulter l’état, exporter vos données ou annuler avant le début du traitement définitif."
              : "Your workspace and links are blocked. Open My data and rights to check status, export your data or cancel before permanent processing starts."}
          </p>
        )}
        <p>
          {fr
            ? "Vos données sont conservées. Vous pouvez toujours exporter vos données et exercer vos droits. Contactez le support pour discuter de cette suspension."
            : "Your data is retained. You can still export your data and exercise your rights. Contact support about this suspension."}
        </p>
        <div className="settings-actions">
          <Link className="button button-primary" href="/privacy/rights">{fr ? "Mes données et mes droits" : "My data and rights"}</Link>
          <Link className="button button-outline" href="/support">{fr ? "Mes demandes et réponses" : "My requests and replies"}</Link>
          <Link className="button button-outline" href="/privacy">{fr ? "Contact et confidentialité" : "Contact and privacy"}</Link>
          <form action={signOut}>
            <button className="button button-quiet">{fr ? "Se déconnecter" : "Sign out"}</button>
          </form>
        </div>
      </section>
    </main>
  );
}
