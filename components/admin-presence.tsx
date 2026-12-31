"use client";
import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { usePreferences } from "./preferences";

type Presence = { count: number; checkedAt: string; windowMinutes: number };
export function AdminPresence({ compact = false }: { compact?: boolean }) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const [data, setData] = useState<Presence | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const update = async () => {
      if (pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const response = await fetch("/api/admin/presence", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Presence unavailable");
        const value: Presence = await response.json();
        if (!controller.signal.aborted) { setData(value); setFailed(false); }
      } catch { if (!controller.signal.aborted) setFailed(true); }
      finally { pending = false; }
    };
    void update();
    const timer = window.setInterval(() => void update(), 60000);
    document.addEventListener("visibilitychange", update);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, []);

  const updatedLabel = failed
    ? (fr ? "Mesure indisponible (nouvelle tentative auto)" : "Measurement unavailable (retrying)")
    : data
      ? `${fr ? "Actualisé à" : "Updated at"} ${new Date(data.checkedAt).toLocaleTimeString(locale)} · ${fr ? "comptes actifs sur les 5 dernières minutes (admins inclus)" : "active accounts in last 5 min (admins included)"}`
      : (fr ? "Chargement de la présence…" : "Loading presence…");

  if (compact) {
    return (
      <span
        className={`admin-presence-pill ${failed ? "is-failed" : ""}`}
        title={updatedLabel}
        aria-label={fr ? `Utilisateurs actifs sur 5 minutes : ${failed ? "indisponible" : data?.count ?? "chargement"}` : `Active users (5m): ${failed ? "unavailable" : data?.count ?? "loading"}`}
      >
        <span className="admin-presence-dot" aria-hidden="true" />
        <output aria-live="polite">{failed ? "—" : data?.count ?? "…"}</output>
        <span>{fr ? "actifs (5 min)" : "active (5m)"}</span>
      </span>
    );
  }

  return (
    <section className="admin-presence" aria-label={fr ? "Présence sur le site" : "Site presence"}>
      <Users size={24} aria-hidden="true" />
      <div>
        <strong>{fr ? "Utilisateurs actifs · 5 dernières minutes" : "Active users · last 5 minutes"}</strong>
        <p>{fr ? "Comptes connectés avec une page visible, administrateurs inclus. Un compte est compté une seule fois." : "Signed-in accounts with a visible page, including administrators. Each account is counted once."}</p>
        <small>{updatedLabel}</small>
      </div>
      <output aria-live="polite">{failed ? "—" : data?.count ?? "…"}</output>
    </section>
  );
}
