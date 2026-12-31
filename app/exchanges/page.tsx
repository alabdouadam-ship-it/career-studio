import Link from "next/link";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { accountKind } from "@/lib/account-kind";
import { accountAccess } from "@/lib/account-access";
import { redirect } from "next/navigation";
import { LanguageControls } from "@/components/preferences";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Mes échanges · Career Studio",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  const params = await searchParams;

  const forward = new URLSearchParams();
  for (const key of ["id", "job", "cv", "dossier", "unread", "tab"]) {
    const value = params[key];
    if (typeof value === "string") forward.set(key, value);
  }

  if (!user) {
    const fr = (await cookies()).get("career-locale")?.value !== "en";
    const text = (a: string, b: string) => (fr ? a : b);
    const returnPath = forward.toString() ? `/exchanges?${forward.toString()}` : "/exchanges";
    return (
      <main className="privacy-page">
        <header className="public-publication-bar">
          <Link href="/"><strong>Career Studio</strong></Link>
          <LanguageControls compact />
        </header>
        <section className="panel">
          <h1>{text("Connexion requise pour continuer", "Sign in to continue")}</h1>
          <p>
            {text(
              "Connectez-vous à votre espace Career Studio : vous serez automatiquement redirigé vers cet échange ou cette candidature.",
              "Sign in to your Career Studio workspace: you will be automatically redirected back to this exchange or application.",
            )}
          </p>
          <div className="settings-actions">
            <Link className="button button-primary" href={`/login?next=${encodeURIComponent(returnPath)}#connexion`}>
              {text("Se connecter et continuer", "Sign in and continue")}
            </Link>
            <Link className="button button-outline" href="/">
              {text("Découvrir Career Studio", "Explore Career Studio")}
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if ((await accountAccess(db)) === "account") redirect("/account-suspended");
  const query = new URLSearchParams({ view: "exchanges" });
  forward.forEach((value, key) => query.set(key, value));
  redirect(((await accountKind(db)) === "recruiter" ? "/recruiter" : "/") + "?" + query);
}
