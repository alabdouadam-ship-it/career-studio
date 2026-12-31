"use client";
import { useEffect, useState } from "react";
import { usePreferences } from "./preferences";

// One request per visible directory page, never one request per badge.
export function useMemberPresence(keys: string[], kind: "id" | "email", refresh = 0) {
  const query = new URLSearchParams([...new Set(keys)].sort().map(key => [kind, key])).toString();
  const [snapshot, setSnapshot] = useState<{ query: string; values: Record<string, { online: boolean; balance?: number }> } | null>(null);
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    let pending = false;
    const update = async () => {
      if (pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const response = await fetch(`/api/admin/presence?${query}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Presence unavailable");
        const data: { members: { id: string; email: string; online: boolean; balance?: number }[] } = await response.json();
        const values = Object.fromEntries(data.members.map(member => [member[kind], { online: member.online, balance: member.balance }]));
        if (!controller.signal.aborted) setSnapshot({ query, values });
      } catch { if (!controller.signal.aborted) setSnapshot(null); }
      finally { pending = false; }
    };
    void update();
    const timer = window.setInterval(() => void update(), 60000);
    document.addEventListener("visibilitychange", update);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [query, kind, refresh]);
  return snapshot?.query === query ? snapshot.values : {};
}

export function AdminPresenceBadge({ online, balance, invited = false }: { online?: boolean; balance?: number; invited?: boolean }) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const state = invited ? "invited" : online === undefined ? "unknown" : online ? "online" : "offline";
  const label = invited ? (fr ? "Pas encore inscrit" : "Not registered yet") : online === undefined ? (fr ? "Présence indisponible" : "Presence unavailable") : online ? (fr ? "En ligne" : "Online") : (fr ? "Hors ligne" : "Offline");
  return <span className="admin-member-indicators"><span className={`admin-presence-badge is-${state}`} title={invited ? label : fr ? "Présence estimée : page visible au cours des 5 dernières minutes. Mise à jour chaque minute." : "Estimated presence: visible page within the last 5 minutes. Updated every minute."}><span aria-hidden="true" />{label}</span>{!invited&&<span className="admin-member-points" title={fr ? "Points disponibles, hors points expirés et réservés. Actualisation chaque minute." : "Available points, excluding expired and reserved points. Updated every minute."}>{typeof balance === "number" ? `${balance.toLocaleString(locale)} points` : (fr ? "Points indisponibles" : "Points unavailable")}</span>}</span>;
}
