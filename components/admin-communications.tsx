"use client";

import { useEffect, useState } from "react";
import { Mail, Megaphone, Plus, Power, Search, Send, Trash2, Users, X } from "lucide-react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import {
  announcementText,
  sanitizeBannerLink,
  type AnnouncementAudience,
  type CommunicationTone,
  type SiteAnnouncement,
} from "@/lib/communications";

type MessageBatchSummary = {
  batch_id: string;
  subject: string;
  body: string;
  tone: CommunicationTone;
  created_at: string;
  recipientCount: number;
  readCount: number;
};

type AdminData = {
  announcements: SiteAnnouncement[];
  batches: MessageBatchSummary[];
};

type DirectoryUser = {
  id: string;
  email: string;
  name?: string | null;
};

type TargetKind = "users" | "all_members" | "candidates" | "recruiters";
type DeliveryMode = "in_app" | "email" | "both";

export function AdminCommunications() {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const tr = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [tab, setTab] = useState<"banners" | "direct">("banners");
  const [data, setData] = useState<AdminData>({ announcements: [], batches: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  // Banner form state
  const [audience, setAudience] = useState<AnnouncementAudience>("all");
  const [bannerTone, setBannerTone] = useState<CommunicationTone>("promo");
  const [messageFr, setMessageFr] = useState("");
  const [messageEn, setMessageEn] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabelFr, setLinkLabelFr] = useState("");
  const [linkLabelEn, setLinkLabelEn] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [dismissible, setDismissible] = useState(true);

  // Direct message form state
  const [target, setTarget] = useState<TargetKind>("users");
  const [delivery, setDelivery] = useState<DeliveryMode>("both");
  const [searchText, setSearchText] = useState("");
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchResults, setSearchResults] = useState<DirectoryUser[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<DirectoryUser[]>([]);
  const [msgTone, setMsgTone] = useState<CommunicationTone>("info");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/communications", { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error("load_failed");
        return (await r.json()) as AdminData;
      })
      .then((json) => {
        if (controller.signal.aborted) return;
        setNowMs(Date.now());
        setData({
          announcements: Array.isArray(json.announcements) ? json.announcements : [],
          batches: Array.isArray(json.batches) ? json.batches : [],
        });
        setError("");
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(
            tr(
              "Impossible de charger les communications. Vérifiez que la migration admin_communications est appliquée.",
              "Unable to load communications. Check that the admin_communications migration is applied.",
            ),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [refresh, fr]);

  async function postAdmin(payload: Record<string, unknown>, okMessage: string): Promise<boolean> {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/admin/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const err = (await r.json().catch(() => null)) as { error?: { code?: string } } | null;
        const code = err?.error?.code;
        if (code === "invalid_link_url") {
          setError(
            tr(
              "Lien invalide : utilisez un chemin interne (/points) ou une URL HTTPS.",
              "Invalid link: use an internal path (/points) or an HTTPS URL.",
            ),
          );
        } else if (code === "no_recipients") {
          setError(tr("Aucun destinataire trouvé pour cette cible.", "No recipients found for this target."));
        } else {
          setError(tr("Action impossible. Réessayez.", "Action failed. Please retry."));
        }
        return false;
      }
      const resJson = (await r.json().catch(() => ({}))) as { recipientCount?: number; emailedCount?: number };
      const parts: string[] = [okMessage];
      if (typeof resJson.recipientCount === "number") parts.push(`(${resJson.recipientCount})`);
      if (typeof resJson.emailedCount === "number" && resJson.emailedCount > 0) {
        parts.push(`· ${resJson.emailedCount} ${tr("e-mail(s) envoyé(s)", "email(s) sent")}`);
      }
      setNotice(parts.join(" "));
      setRefresh((v) => v + 1);
      return true;
    } catch {
      setError(tr("Erreur réseau. Réessayez.", "Network error. Please retry."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function searchUsers(e: React.FormEvent) {
    e.preventDefault();
    const q = searchText.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    setSearchBusy(true);
    try {
      const r = await fetch(`/api/admin/users?q=${encodeURIComponent(q)}&page=1`, { cache: "no-store" });
      if (!r.ok) throw new Error();
      const json = (await r.json()) as { users?: DirectoryUser[] };
      setSearchResults(Array.isArray(json.users) ? json.users.slice(0, 12) : []);
    } catch {
      setSearchResults([]);
    } finally {
      setSearchBusy(false);
    }
  }

  function addRecipient(user: DirectoryUser) {
    setSelectedUsers((prev) => (prev.some((u) => u.id === user.id) ? prev : [...prev, user]));
  }

  function removeRecipient(id: string) {
    setSelectedUsers((prev) => prev.filter((u) => u.id !== id));
  }

  function audienceLabel(a: AnnouncementAudience) {
    if (a === "visitors") return tr("Visiteurs uniquement", "Visitors only");
    if (a === "members") return tr("Membres connectés", "Signed-in members");
    return tr("Tous (visiteurs + membres)", "Everyone (visitors + members)");
  }

  function toneLabel(t: CommunicationTone) {
    if (t === "promo") return tr("Offre / Promo", "Promo");
    if (t === "warning") return tr("Avertissement", "Warning");
    if (t === "critical") return tr("Urgent", "Critical");
    return tr("Information", "Info");
  }

  function targetDescription(kind: TargetKind) {
    if (kind === "all_members") return tr("tous les membres inscrits", "all registered members");
    if (kind === "candidates") return tr("tous les candidats", "all candidates");
    if (kind === "recruiters") return tr("tous les recruteurs", "all recruiters");
    return tr(
      `${selectedUsers.length} utilisateur(s) sélectionné(s)`,
      `${selectedUsers.length} selected user(s)`,
    );
  }

  const preview = announcementText(
    {
      message_fr: messageFr || tr("Aperçu du bandeau d’annonce…", "Announcement banner preview…"),
      message_en: messageEn,
      link_url: sanitizeBannerLink(linkUrl),
      link_label_fr: linkLabelFr,
      link_label_en: linkLabelEn,
    },
    fr ? "fr" : "en",
  );

  return (
    <section className="registration-page">
      <header className="admin-page-header">
        <div>
          <span className="registration-eyebrow">{tr("COMMUNICATIONS", "COMMUNICATIONS")}</span>
          <h1>{tr("Bandeau d’annonces et messages", "Announcements & direct messages")}</h1>
          <p>
            {tr(
              "Publiez un bandeau d’information pour les visiteurs ou membres, ou envoyez un message personnel à un utilisateur ou un groupe.",
              "Publish a news banner for visitors or members, or send a personal message to one user or a group.",
            )}
          </p>
        </div>
      </header>

      <div className="admin-action-row" role="tablist" aria-label={tr("Sections de communication", "Communication tabs")} style={{ marginBottom: 16 }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "banners"}
          className={`button ${tab === "banners" ? "button-primary" : "button-outline"}`}
          onClick={() => setTab("banners")}
        >
          <Megaphone size={16} aria-hidden="true" />
          {tr("Bandeau d’annonces", "Announcement banner")} ({data.announcements.filter((a) => a.active).length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "direct"}
          className={`button ${tab === "direct" ? "button-primary" : "button-outline"}`}
          onClick={() => setTab("direct")}
        >
          <Mail size={16} aria-hidden="true" />
          {tr("Messages personnels", "Direct messages")} ({data.batches.length})
        </button>
      </div>

      {error && (
        <p role="alert" style={{ marginBottom: 12 }}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" style={{ marginBottom: 12 }}>
          {notice}
        </p>
      )}
      {loading && <p role="status">{tr("Chargement…", "Loading…")}</p>}

      {tab === "banners" && (
        <div style={{ display: "grid", gap: 16 }}>
          <form
            className="panel"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await postAdmin(
                {
                  action: "create_announcement",
                  audience,
                  tone: bannerTone,
                  message_fr: messageFr,
                  message_en: messageEn,
                  link_url: linkUrl,
                  link_label_fr: linkLabelFr,
                  link_label_en: linkLabelEn,
                  dismissible,
                  active: true,
                  ends_at: endsAt ? new Date(endsAt).toISOString() : null,
                },
                tr("Bandeau publié.", "Banner published."),
              );
              if (ok) {
                setMessageFr("");
                setMessageEn("");
                setLinkUrl("");
                setLinkLabelFr("");
                setLinkLabelEn("");
                setEndsAt("");
              }
            }}
          >
            <h2>{tr("Nouveau bandeau d’annonce", "New announcement banner")}</h2>
            <p>
              {tr(
                "S’affiche automatiquement en haut du site selon l’audience choisie.",
                "Displayed automatically at the top of the site for the chosen audience.",
              )}
            </p>

            <div className="admin-meter-grid" style={{ marginTop: 12 }}>
              <label className="form-field">
                <span>{tr("Audience", "Audience")}</span>
                <select value={audience} onChange={(e) => setAudience(e.target.value as AnnouncementAudience)}>
                  <option value="all">{tr("Tous (visiteurs + membres)", "Everyone (visitors + members)")}</option>
                  <option value="visitors">{tr("Visiteurs non connectés", "Signed-out visitors")}</option>
                  <option value="members">{tr("Membres connectés", "Signed-in members")}</option>
                </select>
              </label>

              <label className="form-field">
                <span>{tr("Style / ton", "Tone")}</span>
                <select value={bannerTone} onChange={(e) => setBannerTone(e.target.value as CommunicationTone)}>
                  <option value="info">{tr("Information (bleu)", "Info (blue)")}</option>
                  <option value="promo">{tr("Offre / Promo (émeraude)", "Promo (emerald)")}</option>
                  <option value="warning">{tr("Avertissement (ambre)", "Warning (amber)")}</option>
                  <option value="critical">{tr("Urgent (rouge)", "Critical (red)")}</option>
                </select>
              </label>

              <label className="form-field">
                <span>{tr("Fin automatique (optionnel)", "Auto-expire (optional)")}</span>
                <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
              </label>
            </div>

            <div className="admin-meter-grid" style={{ marginTop: 12 }}>
              <label className="form-field">
                <span>{tr("Message en français *", "French message *")}</span>
                <input
                  type="text"
                  required
                  maxLength={500}
                  value={messageFr}
                  onChange={(e) => setMessageFr(e.target.value)}
                  placeholder={tr("Ex. Nouvelle extension Chrome v1.3 disponible !", "e.g. New Chrome extension v1.3 available!")}
                />
              </label>

              <label className="form-field">
                <span>{tr("Message en anglais (optionnel)", "English message (optional)")}</span>
                <input
                  type="text"
                  maxLength={500}
                  value={messageEn}
                  onChange={(e) => setMessageEn(e.target.value)}
                  placeholder="Optional English version (falls back to French if empty)"
                />
              </label>
            </div>

            <div className="admin-meter-grid" style={{ marginTop: 12 }}>
              <label className="form-field">
                <span>{tr("Lien optionnel (/points ou https://…)", "Optional link (/points or https://…)")}</span>
                <input
                  type="text"
                  maxLength={500}
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="/points"
                />
              </label>

              <label className="form-field">
                <span>{tr("Libellé du lien (FR)", "Link label (FR)")}</span>
                <input
                  type="text"
                  maxLength={80}
                  value={linkLabelFr}
                  onChange={(e) => setLinkLabelFr(e.target.value)}
                  placeholder="En savoir plus"
                />
              </label>

              <label className="form-field">
                <span>{tr("Libellé du lien (EN)", "Link label (EN)")}</span>
                <input
                  type="text"
                  maxLength={80}
                  value={linkLabelEn}
                  onChange={(e) => setLinkLabelEn(e.target.value)}
                  placeholder="Learn more"
                />
              </label>
            </div>

            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, marginTop: 12, fontSize: "0.9rem" }}>
              <input type="checkbox" checked={dismissible} onChange={(e) => setDismissible(e.target.checked)} />
              <span>{tr("Autoriser le visiteur à fermer le bandeau", "Allow visitors to dismiss this banner")}</span>
            </label>

            <div style={{ marginTop: 14 }}>
              <small style={{ display: "block", marginBottom: 6, opacity: 0.75 }}>
                {tr("Aperçu en direct", "Live preview")}
              </small>
              <div className={`site-announcement-bar tone-${bannerTone}`} style={{ borderRadius: 8 }}>
                <div className="site-announcement-inner">
                  <Megaphone size={16} aria-hidden="true" />
                  <span className="site-announcement-text">{preview.message}</span>
                  {preview.linkUrl && (
                    <span className="site-announcement-link">{preview.linkLabel}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="admin-action-row" style={{ marginTop: 14 }}>
              <button className="button button-primary" disabled={busy || !messageFr.trim()}>
                <Megaphone size={16} aria-hidden="true" />
                {tr("Publier le bandeau", "Publish banner")}
              </button>
            </div>
          </form>

          <section className="panel">
            <h2>{tr("Bandeaux existants", "Existing banners")}</h2>
            {!data.announcements.length ? (
              <p style={{ opacity: 0.75, marginTop: 8 }}>
                {tr("Aucun bandeau créé pour le moment.", "No announcements created yet.")}
              </p>
            ) : (
              <ul className="registration-list" style={{ marginTop: 12 }}>
                {data.announcements.map((item) => {
                  const expired = Boolean(nowMs > 0 && item.ends_at && Date.parse(item.ends_at) <= nowMs);
                  return (
                    <li key={item.id} style={{ alignItems: "flex-start" }}>
                      <div className="registration-person" style={{ flex: 1 }}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 4 }}>
                          <span className={`admin-badge ${item.active && !expired ? "active" : "account"}`}>
                            {!item.active
                              ? tr("Inactif", "Inactive")
                              : expired
                                ? tr("Expiré", "Expired")
                                : tr("Actif", "Active")}
                          </span>
                          <span className="admin-badge">{audienceLabel(item.audience)}</span>
                          <span className="admin-badge">{toneLabel(item.tone)}</span>
                        </div>
                        <strong>{item.message_fr}</strong>
                        {item.message_en && <small>EN: {item.message_en}</small>}
                        <small>
                          {new Date(item.created_at).toLocaleString(fr ? "fr-FR" : "en-US")}
                          {item.ends_at
                            ? ` · ${tr("Fin", "Ends")}: ${new Date(item.ends_at).toLocaleString(fr ? "fr-FR" : "en-US")}`
                            : ""}
                          {item.link_url ? ` · ${item.link_url}` : ""}
                        </small>
                      </div>
                      <div className="admin-action-row" style={{ marginTop: 0 }}>
                        <button
                          type="button"
                          className="button button-outline"
                          disabled={busy}
                          onClick={() =>
                            postAdmin(
                              { action: "toggle_announcement", id: item.id, active: !item.active },
                              item.active
                                ? tr("Bandeau désactivé.", "Banner deactivated.")
                                : tr("Bandeau activé.", "Banner activated."),
                            )
                          }
                        >
                          <Power size={15} aria-hidden="true" />
                          {item.active ? tr("Désactiver", "Deactivate") : tr("Activer", "Activate")}
                        </button>
                        <button
                          type="button"
                          className="button button-danger-outline"
                          disabled={busy}
                          onClick={async () => {
                            if (
                              await confirm({
                                title: tr("Supprimer ce bandeau ?", "Delete this banner?"),
                                subject: item.message_fr,
                                description: tr(
                                  "Cette annonce sera définitivement retirée du site.",
                                  "This announcement will be permanently removed from the site.",
                                ),
                                action: tr("Supprimer", "Delete"),
                                destructive: true,
                              })
                            ) {
                              await postAdmin(
                                { action: "delete_announcement", id: item.id },
                                tr("Bandeau supprimé.", "Banner deleted."),
                              );
                            }
                          }}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                          {tr("Supprimer", "Delete")}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === "direct" && (
        <div style={{ display: "grid", gap: 16 }}>
          <section className="panel">
            <h2>{tr("Envoyer un message personnel", "Send a direct message")}</h2>
            <p>
              {tr(
                "Les destinataires reçoivent une alerte immédiate dans leur espace connecté et peuvent lire le message dans leur boîte de réception.",
                "Recipients get an instant alert in their workspace and can read the message in their inbox.",
              )}
            </p>

            <div className="admin-action-row" style={{ marginTop: 12, flexWrap: "wrap" }}>
              {(
                [
                  ["users", tr("Un ou plusieurs utilisateurs", "Specific user(s)")],
                  ["all_members", tr("Tous les membres", "All members")],
                  ["candidates", tr("Tous les candidats", "All candidates")],
                  ["recruiters", tr("Tous les recruteurs", "All recruiters")],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`button ${target === value ? "button-primary" : "button-outline"}`}
                  onClick={() => {
                    setTarget(value);
                    setDelivery(value === "users" ? "both" : "in_app");
                  }}
                >
                  <Users size={15} aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>

            {target === "users" && (
              <div style={{ marginTop: 14, padding: 12, borderRadius: 10, border: "1px solid var(--border)" }}>
                <form className="registration-search" onSubmit={searchUsers} style={{ marginTop: 0 }}>
                  <label className="form-field" style={{ flex: 1 }}>
                    <span>{tr("Rechercher un utilisateur par e-mail ou nom", "Search user by email or name")}</span>
                    <input
                      type="search"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="nom@example.com"
                    />
                  </label>
                  <button className="button button-outline" disabled={searchBusy}>
                    <Search size={15} aria-hidden="true" />
                    {tr("Rechercher", "Search")}
                  </button>
                </form>

                {searchResults.length > 0 && (
                  <ul className="registration-list" style={{ marginTop: 10 }}>
                    {searchResults.map((u) => {
                      const already = selectedUsers.some((s) => s.id === u.id);
                      return (
                        <li key={u.id}>
                          <div className="registration-person">
                            <strong>{u.email}</strong>
                            {u.name && <small>{u.name}</small>}
                          </div>
                          <button
                            type="button"
                            className="button button-outline"
                            disabled={already}
                            onClick={() => addRecipient(u)}
                          >
                            <Plus size={14} aria-hidden="true" />
                            {already ? tr("Ajouté", "Added") : tr("Ajouter", "Add")}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {selectedUsers.length === 0 ? (
                    <small style={{ opacity: 0.75 }}>
                      {tr("Aucun destinataire sélectionné.", "No recipients selected yet.")}
                    </small>
                  ) : (
                    selectedUsers.map((u) => (
                      <span
                        key={u.id}
                        className="admin-badge active"
                        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                      >
                        {u.email}
                        <button
                          type="button"
                          aria-label={tr("Retirer", "Remove")}
                          onClick={() => removeRecipient(u.id)}
                          style={{ background: "none", border: 0, cursor: "pointer", padding: 0, color: "inherit", display: "inline-flex" }}
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>
            )}

            <form
              style={{ marginTop: 14, display: "grid", gap: 12 }}
              onSubmit={async (e) => {
                e.preventDefault();
                if (target === "users" && selectedUsers.length === 0) {
                  setError(tr("Sélectionnez au moins un utilisateur.", "Select at least one user."));
                  return;
                }
                const deliveryDesc =
                  delivery === "email"
                    ? tr("Par e-mail uniquement (Resend).", "By email only (Resend).")
                    : delivery === "both"
                      ? tr("Dans leur espace connecté + par e-mail (Resend).", "In their workspace + by email (Resend).")
                      : tr("Dans leur espace connecté uniquement.", "In their workspace only.");
                const confirmed = await confirm({
                  title: tr("Envoyer ce message ?", "Send this message?"),
                  subject: subject.trim(),
                  description: tr(
                    `Destinataires : ${targetDescription(target)}. Canal : ${deliveryDesc}`,
                    `Recipients: ${targetDescription(target)}. Channel: ${deliveryDesc}`,
                  ),
                  action: tr("Envoyer", "Send"),
                });
                if (!confirmed) return;

                const ok = await postAdmin(
                  {
                    action: "send_message",
                    target,
                    userIds: target === "users" ? selectedUsers.map((u) => u.id) : undefined,
                    tone: msgTone,
                    subject,
                    body,
                    delivery,
                  },
                  tr("Message envoyé avec succès", "Message sent successfully"),
                );
                if (ok) {
                  setSubject("");
                  setBody("");
                  setSelectedUsers([]);
                  setSearchResults([]);
                  setSearchText("");
                }
              }}
            >
              <div className="admin-meter-grid">
                <label className="form-field">
                  <span>{tr("Objet *", "Subject *")}</span>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder={tr("Ex. Bonus de points activé sur votre compte", "e.g. Bonus points activated on your account")}
                  />
                </label>

                <label className="form-field">
                  <span>{tr("Ton", "Tone")}</span>
                  <select value={msgTone} onChange={(e) => setMsgTone(e.target.value as CommunicationTone)}>
                    <option value="info">{tr("Information", "Info")}</option>
                    <option value="promo">{tr("Offre / Bonne nouvelle", "Promo / Good news")}</option>
                    <option value="warning">{tr("Avertissement", "Warning")}</option>
                    <option value="critical">{tr("Urgent", "Critical")}</option>
                  </select>
                </label>

                <label className="form-field">
                  <span>{tr("Canal d’envoi", "Delivery channel")}</span>
                  <select value={delivery} onChange={(e) => setDelivery(e.target.value as DeliveryMode)}>
                    <option value="in_app">{tr("Sur le site uniquement", "Site inbox only")}</option>
                    <option value="email">{tr("Par e-mail uniquement (Resend)", "Email only (Resend)")}</option>
                    <option value="both">{tr("Sur le site + par e-mail", "Site inbox + email")}</option>
                  </select>
                </label>
              </div>

              <label className="form-field">
                <span>{tr("Message *", "Message *")}</span>
                <textarea
                  rows={5}
                  required
                  maxLength={4000}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={tr("Rédigez votre message…", "Write your message…")}
                />
              </label>

              <div className="admin-action-row">
                <button
                  className="button button-primary"
                  disabled={busy || !subject.trim() || !body.trim() || (target === "users" && selectedUsers.length === 0)}
                >
                  <Send size={16} aria-hidden="true" />
                  {tr("Envoyer le message", "Send message")}
                </button>
              </div>
            </form>
          </section>

          <section className="panel">
            <h2>{tr("Historique des envois", "Sent history")}</h2>
            {!data.batches.length ? (
              <p style={{ opacity: 0.75, marginTop: 8 }}>
                {tr("Aucun message personnel envoyé pour le moment.", "No direct messages sent yet.")}
              </p>
            ) : (
              <ul className="registration-list" style={{ marginTop: 12 }}>
                {data.batches.map((b) => (
                  <li key={b.batch_id} style={{ alignItems: "flex-start" }}>
                    <div className="registration-person" style={{ flex: 1 }}>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 4 }}>
                        <span className="admin-badge">{toneLabel(b.tone)}</span>
                        <span className={`admin-badge ${b.readCount === b.recipientCount ? "active" : ""}`}>
                          {tr("Lus", "Read")}: {b.readCount} / {b.recipientCount}
                        </span>
                      </div>
                      <strong>{b.subject}</strong>
                      <small style={{ whiteSpace: "pre-line" }}>
                        {b.body.length > 220 ? `${b.body.slice(0, 220)}…` : b.body}
                      </small>
                      <small>{new Date(b.created_at).toLocaleString(fr ? "fr-FR" : "en-US")}</small>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {confirmation}
    </section>
  );
}
