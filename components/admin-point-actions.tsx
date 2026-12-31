"use client";
import { useEffect, useRef, useState } from "react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import { actionLabel } from "@/lib/points/catalog";

type Operation = { id: string; action: string; price: number; state: string; created_at: string };
type Audit = { id: string; actor_id: string | null; kind: string; amount: number; validity_days: number; reason: string; created_at: string };
type Data = { actions: Audit[]; refunded: string[]; policy: { validity_days: number; welcome: number } };

export function AdminPointActions({
  userId,
  email,
  initialized,
  operations,
  onChanged,
  onBusyChange,
  onDirtyChange,
}: {
  userId: string;
  email: string;
  initialized: boolean;
  operations: Operation[];
  onChanged: () => void;
  onBusyChange?: (busy: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [kind, setKind] = useState("grant");
  const [operation, setOperation] = useState("");
  const [amount, setAmount] = useState(100);
  const [days, setDays] = useState(90);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const pending = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/points?user=${userId}`, { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = (await r.json()) as Data;
        if (!controller.signal.aborted) {
          setData(d);
          setDays(d.policy.validity_days);
          setError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [userId, retry]);

  useEffect(() => {
    onDirtyChange?.(reason.trim().length > 0);
  }, [reason, onDirtyChange]);

  const refundable = operations.filter((o) => o.state === "succeeded" && o.price > 0 && !data?.refunded.includes(o.id));

  async function submit() {
    if (pending.current || !data) return;
    const selected = refundable.find((o) => o.id === operation);
    if (kind === "refund" && !selected) return;
    const points = kind === "refund" ? selected!.price : amount;
    const ok = await confirm({
      title: t(
        `${kind === "refund" ? "Rembourser" : "Ajouter"} ${points} points ?`,
        `${kind === "refund" ? "Refund" : "Grant"} ${points} points?`,
      ),
      subject: email,
      description: t(
        `Validité : ${days} jours. Motif visible par l’utilisateur : ${reason.trim()}`,
        `Valid for ${days} days. User-visible reason: ${reason.trim()}`,
      ),
      action: t("Confirmer", "Confirm"),
    });
    if (!ok) return;

    pending.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setMessage("");
    try {
      const input = { userId, kind, days, reason: reason.trim(), ...(kind === "grant" ? { amount } : { operationId: operation }) };
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(input)));
      const key = "admin-points:" + Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
      let id = sessionStorage.getItem(key);
      if (!id) {
        id = crypto.randomUUID();
        sessionStorage.setItem(key, id);
      }
      const response = await fetch("/api/admin/points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, id }),
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(
          result.error?.code === "already_refunded"
            ? t("Cette opération a déjà été remboursée. Actualisez la fiche.", "This operation was already refunded. Refresh the details.")
            : t("Action non confirmée. Réessayez avec les mêmes valeurs pour éviter un doublon.", "Action not confirmed. Retry with the same values to avoid duplication."),
        );
        return;
      }
      sessionStorage.removeItem(key);
      setReason("");
      onDirtyChange?.(false);
      onChanged();
    } catch {
      setMessage(t("Impossible de confirmer. Réessayez sans changer les valeurs ; la même référence sera réutilisée.", "Could not confirm. Retry without changing the values; the same reference will be reused."));
    } finally {
      pending.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
    <section>
      <h3>{t("Actions sur les points", "Point actions")}</h3>
      {error ? (
        <p role="alert">
          {t("Outils indisponibles. Vérifiez la migration.", "Tools unavailable. Check the migration.")}{" "}
          <button className="button button-outline small-button" onClick={() => setRetry((v) => v + 1)}>{t("Réessayer", "Retry")}</button>
        </p>
      ) : !data ? (
        <p role="status">{t("Chargement…", "Loading…")}</p>
      ) : (
        <>
          <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <fieldset disabled={busy}>
              <label>
                {t("Action", "Action")}
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="grant">{t("Ajouter des points", "Grant points")}</option>
                  <option value="refund">{t("Rembourser une opération en points", "Refund an operation in points")}</option>
                </select>
              </label>
              {kind === "grant" ? (
                <label>
                  {t("Nombre de points", "Points")}
                  <input type="number" min={1} max={100000} step={1} required value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
                </label>
              ) : (
                <label>
                  {t("Opération à rembourser", "Operation to refund")}
                  <select required value={operation} onChange={(e) => setOperation(e.target.value)}>
                    <option value="">{t("Choisir parmi les 25 dernières opérations", "Choose from the last 25 operations")}</option>
                    {refundable.map((o) => (
                      <option key={o.id} value={o.id}>
                        {actionLabel(o.action, locale)} · {o.price} points · {new Date(o.created_at).toLocaleString(locale)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {t("Validité du nouveau lot (jours)", "New lot validity (days)")}
                <input type="number" min={1} max={3650} step={1} required value={days} onChange={(e) => setDays(Number(e.target.value))} />
              </label>
              <label>
                {t("Motif obligatoire — visible dans l’historique de l’utilisateur", "Required reason — visible in the user’s history")}
                <textarea minLength={3} maxLength={500} required value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              {!initialized && (
                <p>
                  {t(
                    `Le premier crédit initialise aussi le portefeuille et attribue les ${data.policy.welcome} points de bienvenue prévus par la politique actuelle.`,
                    `The first credit also initializes the wallet and awards the ${data.policy.welcome} welcome points in the current policy.`,
                  )}
                </p>
              )}
              <button className="button button-primary" disabled={busy || reason.trim().length < 3 || (kind === "refund" && !refundable.some((o) => o.id === operation))}>
                {busy ? t("En cours…", "Working…") : t("Vérifier et confirmer", "Review and confirm")}
              </button>
            </fieldset>
          </form>
          <p role="status">{message}</p>
          <details>
            <summary>{t("50 dernières actions administratives", "Last 50 administrative actions")}</summary>
            {!data.actions.length && <p>{t("Aucune action enregistrée.", "No recorded actions.")}</p>}
            <ul>
              {data.actions.map((a) => (
                <li key={a.id}>
                  <strong>{a.kind === "refund" ? t("Remboursement", "Refund") : t("Attribution", "Grant")} +{a.amount}</strong> · {a.validity_days} {t("jours", "days")}
                  <br />
                  {a.reason}
                  <br />
                  {new Date(a.created_at).toLocaleString(locale)}
                  <br />
                  <small style={{ overflowWrap: "anywhere" }}>{t("Administrateur", "Administrator")} : {a.actor_id ?? t("Compte supprimé", "Deleted account")}</small>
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
