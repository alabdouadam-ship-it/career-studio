import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { readInvitation } from "@/app/actions/calendar";
import { RecruiterCalendar } from "@/components/recruiter-calendar";
import { LanguageControls } from "@/components/preferences";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Entretien · Interview",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function BookingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = await readInvitation(token);
  if (!result.ok) {
    const fr = (await cookies()).get("career-locale")?.value !== "en";
    const text = (a: string, b: string) => (fr ? a : b);
    return (
      <main className="privacy-page">
        <header className="public-publication-bar">
          <Link href="/"><strong>Career Studio</strong></Link>
          <LanguageControls compact />
        </header>
        <section className="panel">
          <h1>{text("Invitation indisponible", "Invitation unavailable")}</h1>
          <p>
            {text(
              "Ce lien d’invitation est expiré, désactivé ou invalide. Contactez la personne qui vous l’a transmis pour obtenir un nouveau lien.",
              "This invitation link is expired, disabled, or invalid. Contact the person who sent it to you for an updated link.",
            )}
          </p>
          <div className="settings-actions">
            <Link className="button button-primary" href="/">
              {text("Retour à Career Studio", "Back to Career Studio")}
            </Link>
          </div>
        </section>
      </main>
    );
  }
  return <RecruiterCalendar token={token} initial={result.data} />;
}
