"use client";

import { usePreferences } from "@/components/preferences";

// Shown when the workspace cannot load, e.g. when the database is unreachable.
export default function WorkspaceError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = usePreferences();
  return (
    <main className="auth-page">
      <section className="auth-card" role="alert">
        <p className="auth-brand">Career Studio</p>
        <h1>{t("Your career data could not be loaded.")}</h1>
        <p>{t("Check your connection and try again. Nothing was deleted.")}</p>
        <button
          className="button button-primary auth-button"
          onClick={() => (typeof reset === "function" ? reset() : window.location.reload())}
          type="button"
        >
          {t("Try again")}
        </button>
      </section>
    </main>
  );
}
