"use client";
import { useEffect, useState } from "react";
import { usePreferences } from "./preferences";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

export function PointsInsufficient() {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const [notice, setNotice] = useState<{ balance?: number; price?: number } | null>(null);
  useEffect(() => {
    const show = (event: Event) => setNotice((event as CustomEvent).detail ?? {});
    window.addEventListener("points-insufficient", show);
    return () => window.removeEventListener("points-insufficient", show);
  }, []);
  return <Dialog open={notice !== null} onOpenChange={open => { if (!open) setNotice(null); }}>
    <DialogContent closeLabel={fr ? "Fermer" : "Close"}>
      <DialogHeader><DialogTitle>{fr ? "Pas assez de points pour cette action" : "Not enough points for this action"}</DialogTitle><DialogDescription>{fr ? "Cette demande IA n’a pas été lancée. Vous pouvez fermer ce message et continuer votre travail." : "This AI request was not started. Close this message to continue your work."}</DialogDescription></DialogHeader>
      {notice?.balance !== undefined && notice.price !== undefined && <p>{fr ? `Coût : ${notice.price} points · Disponibles : ${notice.balance} · Manquants : ${Math.max(0, notice.price - notice.balance)}` : `Cost: ${notice.price} points · Available: ${notice.balance} · Missing: ${Math.max(0, notice.price - notice.balance)}`}</p>}
      <p>{fr ? "La consultation, la modification manuelle, l’export et le partage restent toujours gratuits. Pour utiliser les fonctionnalités IA, rechargez votre solde avec un pack de points (sans abonnement)." : "Viewing, manual editing, export and sharing are always free. To use AI features, top up your balance with a one-time point pack (no subscription)."}</p>
      <div className="settings-actions"><a className="button button-primary" href="/points" target="_blank" rel="noopener noreferrer">{fr ? "Acheter des points ↗" : "Buy points ↗"}</a><button className="button button-quiet" onClick={() => setNotice(null)}>{fr ? "Continuer sans IA" : "Continue without AI"}</button></div>
      <p className="field-help">{fr ? "Les liens s’ouvrent dans un autre onglet pour garder votre saisie ici." : "Links open in a new tab to keep your input here."}</p>
    </DialogContent>
  </Dialog>;
}
