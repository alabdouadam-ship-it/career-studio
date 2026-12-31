"use client";
import { useEffect, useRef, useState } from "react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";

type Mode = "active" | "ai" | "account";
type Data = {
  state: { mode: Mode; links_blocked: boolean; revision: number };
  history: { id: string; mode: Mode; actor_id: string | null; reason: string; created_at: string; links_blocked: boolean }[];
};

export function AdminAccountAccess({
  userId,
  protectedAccount,
  onChanged,
  onBusyChange,
  onDirtyChange,
}: {
  userId: string;
  protectedAccount: boolean;
  onChanged: () => void;
  onBusyChange?: (busy: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [data, setData] = useState<Data | null>(null);
  const [mode, setMode] = useState<Mode>("active");
  const [links, setLinks] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const running = useRef(false);

  const labels = {
    active: t("Accès actif", "Active access"),
    ai: t("IA suspendue uniquement", "AI only suspended"),
    account: t("Accès au compte suspendu", "Account access suspended"),
  };

  useEffect(() => {
    const c = new AbortController();
    fetch(`/api/admin/access?user=${userId}`, { cache: "no-store", signal: c.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = (await r.json()) as Data;
        if (!c.signal.aborted) {
          setData(d);
          setMode(d.state.mode);
          setLinks(d.state.links_blocked);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setMessage(fr ? "État indisponible. Vérifiez la migration." : "State unavailable. Check the migration.");
      });
    return () => c.abort();
  }, [userId, retry, fr]);

  useEffect(() => {
    const dirty = Boolean(
      reason.trim().length > 0 || (data && (mode !== data.state.mode || links !== data.state.links_blocked)),
    );
    onDirtyChange?.(dirty);
  }, [data, mode, links, reason, onDirtyChange]);

  async function submit() {
    if (!data || running.current) return;
    const ok = await confirm({
      title: t(`Appliquer « ${labels[mode]} » ?`, `Apply “${labels[mode]}”?`),
      description: t(
        `Liens publics ${mode === "account" && links ? "bloqués" : "conservés"}. Aucun document ne sera supprimé.`,
        `Public links ${mode === "account" && links ? "blocked" : "preserved"}. No documents will be deleted.`,
      ),
      action: t("Confirmer", "Confirm"),
      destructive: mode === "account",
    });
    if (!ok) return;

    running.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setMessage("");
    try {
      const input = { userId, mode, links: mode === "account" && links, reason: reason.trim(), revision: data.state.revision };
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(input)));
      const key = "admin-access:" + Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, "0")).join("");
      let id = sessionStorage.getItem(key);
      if (!id) {
        id = crypto.randomUUID();
        sessionStorage.setItem(key, id);
      }
      const r = await fetch("/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, id }),
      });
      const result = await r.json();
      if (!r.ok) {
        setMessage(
          result.error?.code === "access_changed"
            ? t("État modifié par un autre administrateur. Rechargez la fiche avant de recommencer.", "Another administrator changed this account. Reload the details first.")
            : result.error?.code === "protected_account"
              ? t("Compte administrateur protégé.", "Protected administrator account.")
              : t("Action non confirmée. Réessayez avec les mêmes valeurs.", "Action not confirmed. Retry with the same values."),
        );
        return;
      }
      sessionStorage.removeItem(key);
      setReason("");
      onDirtyChange?.(false);
      onChanged();
    } catch {
      setMessage(t("Action non confirmée. Réessayez sans changer les valeurs.", "Action not confirmed. Retry without changing the values."));
    } finally {
      running.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
    <section>
      <h3>{t("Contrôle des accès", "Access control")}</h3>
      <p role="status">{message}</p>
      {!data ? (
        <button type="button" className="button button-outline" onClick={() => setRetry((v) => v + 1)}>
          {t("Charger / réessayer", "Load / retry")}
        </button>
      ) : (
        <>
          <p>
            <span className={`admin-badge ${data.state.mode}`}>{labels[data.state.mode]}</span> ·{" "}
            {data.state.links_blocked
              ? t("Liens publics temporairement bloqués", "Public links temporarily blocked")
              : t("Liens publics selon leurs paramètres habituels", "Public links follow their normal settings")}
          </p>
          {protectedAccount ? (
            <p>{t("Les comptes administrateurs sont protégés contre la suspension dans cet écran.", "Administrator accounts cannot be suspended from this screen.")}</p>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
              <fieldset disabled={busy}>
                <label>
                  {t("Nouvel état", "New state")}
                  <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                    {Object.entries(labels).map(([value, label]) => (
                      <option value={value} key={value}>{label}</option>
                    ))}
                  </select>
                </label>
                {mode === "account" && (
                  <label>
                    <span>
                      <input type="checkbox" checked={links} onChange={(e) => setLinks(e.target.checked)} />{" "}
                      {t("Bloquer aussi les liens de documents et les invitations", "Also block document links and invitations")}
                    </span>
                  </label>
                )}
                <p>
                  {t(
                    "IA suspendue : consultation et export restent disponibles. Compte suspendu : accès normal bloqué, droits RGPD accessibles.",
                    "AI suspension keeps viewing and export available. Account suspension blocks normal access while preserving privacy rights.",
                  )}
                </p>
                <label>
                  {t("Motif obligatoire — journal interne", "Required reason — internal log")}
                  <textarea required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
                <button className="button button-primary" disabled={busy || reason.trim().length < 3}>
                  {t("Vérifier et confirmer", "Review and confirm")}
                </button>
              </fieldset>
            </form>
          )}
          <details>
            <summary>{t("25 dernières modifications d’accès", "Last 25 access changes")}</summary>
            <ul>
              {data.history.map((row) => (
                <li key={row.id}>
                  <strong>{labels[row.mode]}</strong> · {new Date(row.created_at).toLocaleString(locale)}
                  <br />
                  {row.reason}
                  <br />
                  <small style={{ overflowWrap: "anywhere" }}>Admin : {row.actor_id ?? "—"}</small>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      {confirmation}
    </section>
  );
}
