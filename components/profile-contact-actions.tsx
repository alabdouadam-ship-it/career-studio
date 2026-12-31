"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";
import { usePreferences } from "./preferences";

export function ProfileContactActions({ token, enabled, booking }: { token: string; enabled: boolean; booking: boolean }) {
  const router = useRouter();
  const { locale } = usePreferences();
  const t = (a: string, b: string) => (locale === "fr" ? a : b);
  const [draft, setDraft] = useState({ name: "", company: "", email: "", message: "" });
  const [mode, setMode] = useState<"message" | "booking" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/profile-contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          action: mode,
          name: form.get("name"),
          company: form.get("company"),
          email: form.get("email"),
          message: form.get("message") ?? "",
          website: form.get("website") ?? "",
          consent: form.get("consent") === "on",
        }),
      });
      if (!r.ok) throw Error(r.status === 429 ? "limit" : "failed");
      const d = await r.json();
      if (mode === "booking" && /^[a-f0-9]{64}$/.test(d.bookingToken)) {
        router.push("/book/" + d.bookingToken);
        return;
      }
      setDone(true);
      setDraft({ name: "", company: "", email: "", message: "" });
    } catch (e) {
      setError(
        t(
          e instanceof Error && e.message === "limit"
            ? "Limite d’envoi atteinte. Réessayez demain."
            : "Envoi non confirmé. Votre texte est conservé ; réessayez plus tard.",
          "Request failed or the sending limit was reached. Your text is kept; try again later.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  function open(value: "message" | "booking") {
    setMode(value);
    setError("");
    setDone(false);
  }

  if (!enabled && !booking) return null;

  return (
    <>
      {enabled && (
        <button type="button" className="button button-primary" data-showcase-event="message" onClick={() => open("message")}>
          {t("Envoyer un message au candidat", "Message the candidate")}
        </button>
      )}
      {booking && (
        <button type="button" className="button button-outline" data-showcase-event="booking" onClick={() => open("booking")}>
          {t("Réserver un échange", "Book a conversation")}
        </button>
      )}
      {mode && (
        <Dialog open onOpenChange={(v) => { if (!v && !busy) setMode(null); }}>
          <DialogContent className="profile-share-dialog" showCloseButton={!busy} closeLabel={t("Fermer", "Close")}>
            <DialogHeader>
              <DialogTitle>{t(mode === "message" ? "Envoyer un message" : "Réserver un échange", mode === "message" ? "Send a message" : "Book a conversation")}</DialogTitle>
              <DialogDescription>
                {t(
                  "Vos coordonnées seront transmises directement au candidat. Aucun compte n’est nécessaire.",
                  "Your contact details will be sent directly to the candidate. No account is required.",
                )}
              </DialogDescription>
            </DialogHeader>
            {done ? (
              <p role="status">
                {t(
                  "Votre message a bien été transmis dans l’espace Career Studio du candidat.",
                  "Your message has been delivered to the candidate’s Career Studio inbox.",
                )}
              </p>
            ) : (
              <form onSubmit={submit} className="profile-contact-form">
                <fieldset disabled={busy}>
                  <label>
                    {t("Votre nom *", "Your name *")}
                    <input name="name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} autoComplete="name" required maxLength={200} />
                  </label>
                  <label>
                    {t(mode === "booking" ? "Entreprise *" : "Entreprise (facultatif)", mode === "booking" ? "Company *" : "Company (optional)")}
                    <input name="company" value={draft.company} onChange={(e) => setDraft({ ...draft, company: e.target.value })} autoComplete="organization" required={mode === "booking"} maxLength={200} />
                  </label>
                  <label>
                    {t("Votre e-mail *", "Your email *")}
                    <input name="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} type="email" autoComplete="email" required maxLength={320} />
                  </label>
                  {mode === "message" && (
                    <label>
                      {t("Votre message *", "Your message *")}
                      <textarea name="message" value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} rows={5} required maxLength={4000} />
                    </label>
                  )}
                  <div hidden aria-hidden="true">
                    <input name="website" tabIndex={-1} autoComplete="off" />
                  </div>
                  <label className="profile-contact-consent">
                    <input name="consent" type="checkbox" required />
                    {t("J’accepte de transmettre ces informations au candidat pour cet échange.", "I agree to send these details to the candidate for this conversation.")}
                  </label>
                  {mode === "booking" && (
                    <p>
                      {t(
                        "Vous accéderez immédiatement aux disponibilités via un lien personnel (valable 7 jours). Conservez ce lien pour déplacer ou annuler votre rendez-vous.",
                        "You will immediately access available times through a personal link (valid 7 days). Keep this link to reschedule or cancel your appointment.",
                      )}
                    </p>
                  )}
                  {error && <p role="alert" className="inline-error">{error}</p>}
                  <button className="button button-primary" type="submit">
                    {t(busy ? "Envoi…" : mode === "message" ? "Envoyer le message" : "Choisir un horaire", busy ? "Sending…" : mode === "message" ? "Send message" : "Choose a time")}
                  </button>
                </fieldset>
              </form>
            )}
            <button className="button button-outline" disabled={busy} onClick={() => setMode(null)}>
              {t("Fermer", "Close")}
            </button>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
