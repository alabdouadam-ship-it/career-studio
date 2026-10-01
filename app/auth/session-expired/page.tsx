"use client";

import { recoverSession } from "@/app/auth/actions";
import { usePreferences } from "@/components/preferences";

// A GET only displays this page. Session cookies change on an explicit,
// same-origin Server Action submission, never on navigation or prefetch.
export default function SessionExpiredPage() {
  const { t } = usePreferences();
  return <main className="auth-page"><section className="auth-card">
    <h1>{t("Please sign in again.")}</h1>
    <p>{t("Your session could not be used. Reconnect to continue. Your saved data is kept.")}</p>
    <form action={recoverSession}><button className="button button-primary" type="submit">{t("Reconnect")}</button></form>
  </section></main>;
}
