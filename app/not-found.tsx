import Link from "next/link";
import { cookies } from "next/headers";
import { LanguageControls } from "@/components/preferences";

export default async function NotFound() {
  const fr = (await cookies()).get("career-locale")?.value !== "en";
  const text = (a: string, b: string) => (fr ? a : b);

  return (
    <main className="privacy-page" style={{ minHeight: "65vh", display: "grid", alignContent: "center", gap: "16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
        <Link href="/" style={{ fontWeight: 700 }}>← Career Studio</Link>
        <LanguageControls />
      </div>
      <section className="panel" style={{ padding: "32px", display: "grid", gap: "12px" }}>
        <p style={{ fontSize: "13px", fontWeight: 700, color: "var(--primary)", letterSpacing: "0.08em", textTransform: "uppercase" }}>404</p>
        <h1 style={{ margin: 0 }}>{text("Cette page est introuvable.", "This page could not be found.")}</h1>
        <p style={{ color: "var(--muted-foreground)" }}>
          {text(
            "Le lien suivi a peut-être expiré, été désactivé ou contient une erreur d’adresse.",
            "The link you followed may have expired, been revoked, or contain a typo.",
          )}
        </p>
        <div className="settings-actions">
          <Link className="button button-primary" href="/">
            {text("Retour à l’accueil", "Back to home")}
          </Link>
          <Link className="button button-outline" href="/support">
            {text("Assistance", "Support")}
          </Link>
        </div>
      </section>
    </main>
  );
}
