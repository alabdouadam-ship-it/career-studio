"use client";

import Link from "next/link";
import { recoverSession } from "@/app/auth/actions";
import { LanguageControls, usePreferences } from "@/components/preferences";

// A GET only displays this page. Session cookies change on an explicit,
// same-origin Server Action submission, never on navigation or prefetch.
export default function SessionExpiredPage() {
  const { t } = usePreferences();
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="public-publication-bar" style={{ marginBottom: 16 }}>
          <Link href="/"><strong>Career Studio</strong></Link>
          <LanguageControls compact />
        </div>
        <h1>{t("Please sign in again.")}</h1>
        <p>{t("Your session could not be used. Reconnect to continue. Your saved data is kept.")}</p>
        <form action={recoverSession}>
          <button className="button button-primary" type="submit">{t("Reconnect")}</button>
        </form>
      </section>
    </main>
  );
}
