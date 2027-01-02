"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { KeyRound } from "lucide-react";

/**
 * Passcode gate rendered server-side BEFORE any document snapshot is sent to the browser.
 * Never exposes candidate name, title, or document content before verification succeeds.
 */
export function SharedCvPasscodeGate({ token }: { token: string }) {
  const router = useRouter();
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !passcode.trim()) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/shared-cv-unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, passcode }),
      });
      if (r.ok) {
        router.refresh();
        return;
      }
      const d = await r.json().catch(() => ({}));
      if (r.status === 429 || d.error === "rate_limited") {
        setError("Trop de tentatives incorrectes. Réessayez dans 15 minutes. / Too many incorrect attempts. Try again in 15 minutes.");
      } else if (r.status === 404 || d.error === "unavailable") {
        setError("Ce lien n’est plus disponible. / This link is no longer available.");
      } else {
        setError("Code d’accès incorrect. / Incorrect access code.");
      }
    } catch {
      setError("Vérification impossible. Réessayez. / Verification unavailable. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="public-link-unavailable">
      <div className="public-link-unavailable-card">
        <p className="public-link-brand">Career Studio</p>
        <div className="public-passcode-icon" aria-hidden="true">
          <KeyRound size={26} />
        </div>
        <h1>Accès protégé par code</h1>
        <p>Saisissez le code d’accès communiqué séparément pour consulter ces documents.</p>
        <p lang="en" className="public-link-en">
          Enter the access code shared separately to view these documents.
        </p>
        <form onSubmit={submit} className="public-passcode-form">
          <label className="form-field">
            <span>Code d’accès / Access code</span>
            <input
              type="password"
              autoComplete="off"
              maxLength={64}
              required
              disabled={busy}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
            />
          </label>
          {error && <p role="alert" className="inline-error">{error}</p>}
          <button type="submit" className="button button-primary" disabled={busy || !passcode.trim()}>
            {busy ? "Vérification…" : "Ouvrir les documents / Open documents"}
          </button>
        </form>
      </div>
    </main>
  );
}
