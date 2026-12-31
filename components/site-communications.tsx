"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Megaphone, Mail, X, CheckCheck } from "lucide-react";
import { usePreferences } from "./preferences";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";
import { announcementText, type DirectMessage, type SiteAnnouncement } from "@/lib/communications";

type Payload = {
  announcements: SiteAnnouncement[];
  messages: DirectMessage[];
  unreadCount: number;
};

export function SiteCommunications() {
  const pathname = usePathname();
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);

  const [data, setData] = useState<Payload>({ announcements: [], messages: [], unreadCount: 0 });
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const isAdminPath = pathname?.startsWith("/admin") || pathname?.startsWith("/ai-routing");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const raw = sessionStorage.getItem("cs-dismissed-announcements");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setDismissed(parsed.filter((x): x is string => typeof x === "string"));
        }
      } catch { /* ignore storage errors */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;

    const load = async () => {
      if (pending || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const r = await fetch("/api/communications", { cache: "no-store", signal: controller.signal });
        if (!r.ok) return;
        const json = (await r.json()) as Payload;
        if (!controller.signal.aborted) {
          setData({
            announcements: Array.isArray(json.announcements) ? json.announcements : [],
            messages: Array.isArray(json.messages) ? json.messages : [],
            unreadCount: Number(json.unreadCount ?? 0),
          });
        }
      } catch { /* ignore transient fetch issues */ }
      finally { pending = false; }
    };

    void load();
    const timer = window.setInterval(() => void load(), 60000);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [isAdminPath, pathname]);

  const visibleAnnouncements = isAdminPath
    ? []
    : data.announcements.filter((a) => !a.dismissible || !dismissed.includes(a.id));

  function dismiss(id: string) {
    const next = [...new Set([...dismissed, id])];
    setDismissed(next);
    try { sessionStorage.setItem("cs-dismissed-announcements", JSON.stringify(next)); } catch { /* ignore */ }
  }

  async function markRead(payload: { id: string } | { all: true }) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fetch("/api/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) return;
      const nowIso = new Date().toISOString();
      setData((current) => {
        const nextMessages = current.messages.map((m) =>
          "all" in payload || m.id === payload.id ? { ...m, read_at: m.read_at ?? nowIso } : m,
        );
        return {
          ...current,
          messages: nextMessages,
          unreadCount: nextMessages.filter((m) => !m.read_at).length,
        };
      });
    } finally {
      setBusy(false);
    }
  }

  if (!visibleAnnouncements.length && data.unreadCount === 0 && !inboxOpen) return null;

  return (
    <div className="site-communications no-print">
      {visibleAnnouncements.map((item) => {
        const { message, linkUrl, linkLabel } = announcementText(item, locale === "en" ? "en" : "fr");
        return (
          <div key={item.id} className={`site-announcement-bar tone-${item.tone}`} role="status">
            <div className="site-announcement-inner">
              <Megaphone size={15} aria-hidden="true" />
              <span className="site-announcement-text">{message}</span>
              {linkUrl && (
                <a
                  className="site-announcement-link"
                  href={linkUrl}
                  target={linkUrl.startsWith("https://") ? "_blank" : undefined}
                  rel={linkUrl.startsWith("https://") ? "noopener noreferrer" : undefined}
                >
                  {linkLabel} →
                </a>
              )}
              {item.dismissible && (
                <button
                  type="button"
                  className="site-announcement-close"
                  aria-label={t("Fermer l’annonce", "Dismiss announcement")}
                  onClick={() => dismiss(item.id)}
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </div>
        );
      })}

      {data.unreadCount > 0 && (
        <div className="site-direct-alert" role="status">
          <div className="site-announcement-inner">
            <Mail size={15} aria-hidden="true" />
            <span className="site-announcement-text">
              {t(
                `Vous avez ${data.unreadCount} message(s) personnel(s) de l’équipe Career Studio.`,
                `You have ${data.unreadCount} personal message(s) from the Career Studio team.`,
              )}
            </span>
            <button type="button" className="button button-primary small-button" onClick={() => setInboxOpen(true)}>
              {t("Lire", "Read")} ({data.unreadCount})
            </button>
          </div>
        </div>
      )}

      {inboxOpen && (
        <Dialog open onOpenChange={setInboxOpen}>
          <DialogContent scrollable className="profile-share-dialog" closeLabel={t("Fermer", "Close")}>
            <DialogHeader>
              <DialogTitle>{t("Messages de Career Studio", "Messages from Career Studio")}</DialogTitle>
              <DialogDescription>
                {t("Messages personnels envoyés à votre compte par l’administration.", "Personal messages sent to your account by administration.")}
              </DialogDescription>
            </DialogHeader>
            {data.unreadCount > 0 && (
              <div style={{ marginBottom: 12 }}>
                <button type="button" className="button button-outline small-button" disabled={busy} onClick={() => void markRead({ all: true })}>
                  <CheckCheck size={14} /> {t("Tout marquer comme lu", "Mark all as read")}
                </button>
              </div>
            )}
            {data.messages.length === 0 ? (
              <p>{t("Aucun message.", "No messages.")}</p>
            ) : (
              <div className="direct-messages-list">
                {data.messages.map((m) => (
                  <article key={m.id} className={`direct-message-card tone-${m.tone} ${m.read_at ? "is-read" : "is-unread"}`}>
                    <div className="direct-message-head">
                      <strong>{m.subject}</strong>
                      <small>{new Date(m.created_at).toLocaleString(locale)}</small>
                    </div>
                    <p style={{ whiteSpace: "pre-wrap" }}>{m.body}</p>
                    {!m.read_at && (
                      <button type="button" className="button button-outline small-button" disabled={busy} onClick={() => void markRead({ id: m.id })}>
                        {t("Marquer comme lu", "Mark as read")}
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
