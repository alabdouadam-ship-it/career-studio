"use client";

import { usePreferences } from "@/components/preferences";

// Shown when the workspace cannot load, e.g. when the database is unreachable.
export default function WorkspaceError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const { t } = usePreferences();
  return (
    <main className="auth-page">
      <section className="auth-card" role="alert">
        <p className="auth-brand">Career Studio</p>
        <h1>{t("Your career data could not be loaded.")}</h1>
        <p>{t("Check your connection and try again. Nothing was deleted.")}</p>
        <button className="button button-primary auth-button" onClick={retry} type="button">{t("Try again")}</button>
      </section>
    </main>
  );
}
