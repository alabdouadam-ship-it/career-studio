"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Clock, ExternalLink, Inbox, MessageSquarePlus, RefreshCw } from "lucide-react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import { requestDeadline } from "@/lib/request-deadline";
import { SupportHelpCenter } from "./support-help-center";

type Item = {
  id: string;
  kind: string;
  status: string;
  subject: string;
  created_at: string;
  email?: string;
  assigned_to?: string | null;
  revision: number;
  details?: string;
};
type Detail = {
  item: Item;
  messages: { id: string; from_admin: boolean; body: string; created_at: string; notification_seq?: number }[];
  history?: { id: number; actor_id: string; status: string; created_at: string }[];
};

export function RequestCenter({
  admin = false,
  embedded = false,
  initialId,
  pointsRequest = false,
  reportExchange,
}: {
  reportExchange?: string;
  embedded?: boolean;
  admin?: boolean;
  initialId?: string;
  pointsRequest?: boolean;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const base = admin ? "/api/admin/requests" : "/api/support";
  const { confirm, confirmation } = useConfirmAction();

  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("open");
  const [kind, setKind] = useState("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(initialId ?? "");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [subject, setSubject] = useState(
    reportExchange && !admin
      ? t("Signalement concernant un échange", "Report an exchange")
      : pointsRequest && !admin
        ? t("Demande de points supplémentaires", "Request for additional points")
        : "",
  );
  const [description, setDescription] = useState(
    reportExchange ? `${t("Référence de l’échange", "Exchange reference")}: ${reportExchange}\n\n` : "",
  );
  const [body, setBody] = useState("");
  const [nextStatus, setNextStatus] = useState("processing");
  const [assignment, setAssignment] = useState("keep");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [composerOpen, setComposerOpen] = useState(Boolean(pointsRequest || reportExchange));
  const [historyOpen, setHistoryOpen] = useState(Boolean(initialId));
  const ticketSectionRef = useRef<HTMLElement | null>(null);
  const running = useRef(false);
  const [now, setNow] = useState(() => Date.now());

  const labels: Record<string, string> = fr
    ? { support: "Assistance", access: "Accès aux données", rectification: "Rectification", erasure: "Effacement", restriction: "Limitation", objection: "Opposition", received: "Reçue", processing: "En cours", completed: "Traitée" }
    : { support: "Support", access: "Data access", rectification: "Correction", erasure: "Erasure", restriction: "Restriction", objection: "Objection", received: "Received", processing: "In progress", completed: "Completed" };

  const [unread, setUnread] = useState<string[]>([]);

  function openTicketFromAssistant(prefill: { subject: string; description: string }) {
    if (prefill.subject) setSubject(prefill.subject);
    if (prefill.description) setDescription(prefill.description);
    setComposerOpen(true);
    window.setTimeout(() => {
      ticketSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }

  useEffect(() => {
    if (admin) return;
    const c = new AbortController();
    fetch("/api/support/notifications", { cache: "no-store", signal: c.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((d) => {
        if (!c.signal.aborted) {
          setUnread(d.unreadIds);
          if (Array.isArray(d.unreadIds) && d.unreadIds.length > 0) {
            setHistoryOpen(true);
          }
        }
      })
      .catch(() => {});
    return () => c.abort();
  }, [admin, revision]);

  useEffect(() => {
    const guard = (event: Event) => {
      if (
        (busy || body.trim() || description.trim() || (!pointsRequest && !reportExchange && subject.trim())) &&
        (busy || !window.confirm(locale === "fr" ? "Quitter cette page et abandonner la saisie non envoyée ?" : "Leave this page and discard unsent input?"))
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener("workspace-before-navigate", guard);
    return () => window.removeEventListener("workspace-before-navigate", guard);
  }, [busy, body, description, subject, pointsRequest, reportExchange, locale]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (body.trim() || subject.trim() || description.trim()) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [body, subject, description]);

  async function markRead() {
    const through = Math.max(0, ...(detail?.messages ?? []).filter((m) => m.from_admin).map((m) => m.notification_seq ?? 0));
    if (!through || busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/support/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: selected, through }),
      });
      if (!response.ok) throw Error();
      window.dispatchEvent(new Event("support-updated"));
      setRevision((v) => v + 1);
      setNotice(t("Réponses affichées marquées comme lues.", "Displayed replies marked as read."));
    } catch {
      setNotice(t("Lecture non enregistrée. Réessayez.", "Read status was not saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const c = new AbortController();
    fetch(admin ? `${base}?status=${status}&kind=${kind}&q=${encodeURIComponent(query)}&page=${page}` : base, {
      cache: "no-store",
      signal: c.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = await r.json();
        if (!c.signal.aborted) {
          setItems(d.items);
          setTotal(d.total ?? d.items.length);
          setListError(false);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setListError(true);
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [admin, base, status, kind, query, page, revision]);

  useEffect(() => {
    if (!selected) return;
    const c = new AbortController();
    fetch(`${base}?id=${encodeURIComponent(selected)}`, { cache: "no-store", signal: c.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = (await r.json()) as Detail;
        if (!c.signal.aborted) {
          setDetail(d);
          setNextStatus(d.item.status);
          setAssignment("keep");
          setDetailError(false);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setDetailError(true);
      });
    return () => c.abort();
  }, [base, selected, revision]);

  function refresh() {
    setLoading(true);
    setNow(Date.now());
    setRevision((v) => v + 1);
  }

  async function selectRequest(id: string) {
    if (body.trim()) {
      const ok = await confirm({
        title: t("Abandonner la réponse non envoyée ?", "Discard unsent reply?"),
        description: t("Votre brouillon de réponse sera effacé.", "Your reply draft will be cleared."),
        action: t("Abandonner", "Discard"),
      });
      if (!ok) return;
    }
    setSelected(id);
    setDetail(null);
    setDetailError(false);
    setBody("");
    setRevision((v) => v + 1);
  }

  async function send(action: "create" | "reply" | "admin") {
    if (running.current) return;
    if (action !== "create" && (!detail || detail.item.id !== selected)) return;
    if (action === "admin" && nextStatus === "completed") {
      const ok = await confirm({
        title: t("Clôturer cette demande ?", "Close this request?"),
        description: t(
          "Cette réponse sera visible par l’utilisateur. Vérifiez que les actions nécessaires ont été réalisées. Cette clôture ne supprime aucune donnée.",
          "This response will be visible to the user. Verify required actions were performed. Closing does not delete any data.",
        ),
        action: t("Clôturer et publier", "Close and publish"),
      });
      if (!ok) return;
    }
    running.current = true;
    setBusy(true);
    setNotice("");
    try {
      let input: Record<string, unknown>;
      if (action === "admin") {
        input = {
          requestId: selected,
          revision: detail!.item.revision,
          status: nextStatus,
          assign: assignment === "keep" ? null : assignment === "me",
          body: body.trim(),
        };
      } else {
        input =
          action === "create"
            ? { action, subject: subject.trim(), details: description.trim() }
            : { action, requestId: selected, body: body.trim() };
      }
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(base + JSON.stringify(input)));
      const key = "request-action:" + Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, "0")).join("");
      let id = sessionStorage.getItem(key);
      if (!id) {
        id = crypto.randomUUID();
        sessionStorage.setItem(key, id);
      }
      input = { ...input, [action === "admin" ? "messageId" : "id"]: id };
      const r = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const result = await r.json();
      if (!r.ok) {
        const code = result.error?.code;
        setNotice(
          code === "request_changed"
            ? t("La demande a changé ou a déjà été enregistrée. Actualisez et vérifiez avant de renvoyer.", "The request changed or was already saved. Refresh and check before resending.")
            : code === "request_limit"
              ? t("Limite atteinte : 5 demandes d’assistance ouvertes ou 20 réponses par heure.", "Limit reached: 5 open support requests or 20 replies per hour.")
              : t("Enregistrement non confirmé. Réessayez sans changer le texte, ou actualisez pour vérifier.", "Save not confirmed. Retry without changing the text, or refresh to check."),
        );
        return;
      }
      window.dispatchEvent(new Event("support-updated"));
      sessionStorage.removeItem(key);
      setNotice(t("Enregistré. Les réponses se consultent ici ; aucun e-mail n’est envoyé.", "Saved. Replies are available here; no email is sent."));
      setBody("");
      if (action === "create") {
        setSubject("");
        setDescription("");
        setSelected(result.id);
        setDetail(null);
        setComposerOpen(false);
        setHistoryOpen(true);
      }
      refresh();
    } catch {
      setNotice(t("Connexion interrompue. Votre texte est conservé dans ce formulaire. Réessayez sans le modifier.", "Connection interrupted. Your text remains in this form. Retry without changing it."));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const date = (s: string) => new Date(s).toLocaleString(locale);
  const opened = detail?.item.id === selected ? detail : null;
  const overdueCount = admin
    ? items.filter((i) => i.status !== "completed" && Date.parse(requestDeadline(i.created_at, i.kind)) < now).length
    : 0;

  const listPanel = (
    <section className="panel">
      <div className="registration-directory-heading" style={{ marginBottom: 12 }}>
        <h2>{t("Demandes", "Requests")}</h2>
        <div className="admin-member-indicators">
          <span className="admin-badge">{admin ? `${total} ${t("demandes", "requests")}` : `${items.length}`}</span>
          {admin && overdueCount > 0 && (
            <span className="admin-badge account">{overdueCount} {t("en retard", "overdue")}</span>
          )}
        </div>
      </div>

      {admin && (
        <form
          className="admin-request-filters"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
            setPage(1);
            refresh();
          }}
        >
          <label>
            {t("E-mail, sujet ou référence", "Email, subject or reference")}
            <input value={search} onChange={(e) => setSearch(e.target.value)} maxLength={200} />
          </label>
          <label>
            {t("Statut", "Status")}
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); setLoading(true); }}>
              <option value="open">{t("À traiter", "Open")}</option>
              <option value="all">{t("Tous", "All")}</option>
              {["received", "processing", "completed"].map((s) => (
                <option key={s} value={s}>{labels[s]}</option>
              ))}
            </select>
          </label>
          <label>
            {t("Type", "Type")}
            <select value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); setLoading(true); }}>
              <option value="all">{t("Tous", "All")}</option>
              <option value="support">{labels.support}</option>
              <option value="privacy">RGPD / GDPR</option>
            </select>
          </label>
          <button className="button button-outline">{t("Rechercher", "Search")}</button>
        </form>
      )}

      {!admin && (
        <button className="button button-outline" type="button" onClick={refresh} disabled={busy || loading}>
          {t("Actualiser", "Refresh")}
        </button>
      )}

      {loading ? (
        <p role="status">{t("Chargement…", "Loading…")}</p>
      ) : listError ? (
        <p role="alert">
          {admin
            ? t("Demandes indisponibles. Vérifiez la migration ou réessayez.", "Requests unavailable. Check the migration or retry.")
            : t("Impossible de charger vos demandes. Utilisez Actualiser pour réessayer.", "Could not load your requests. Use Refresh to retry.")}
        </p>
      ) : (
        <>
          {!admin && <p>{t("Vos 100 dernières demandes.", "Your last 100 requests.")}</p>}
          {!items.length && <p>{t("Aucune demande.", "No requests.")}</p>}
          <ul className={admin ? "admin-users-list" : undefined}>
            {items.map((i) => {
              const late = i.status !== "completed" && Date.parse(requestDeadline(i.created_at, i.kind)) < now;
              const statusTone = i.status === "completed" ? "active" : i.status === "processing" ? "ai" : "account";
              return (
                <li key={i.id} className={admin ? "admin-request-row" + (selected === i.id ? " is-selected" : "") : undefined}>
                  <button
                    aria-pressed={selected === i.id}
                    className="button button-outline"
                    disabled={busy}
                    onClick={() => void selectRequest(i.id)}
                  >
                    {i.subject || labels[i.kind]}
                    {unread.includes(i.id) && <strong> · {t("Nouvelle réponse", "New reply")}</strong>}
                  </button>
                  <div className="admin-member-indicators" style={{ marginTop: 8 }}>
                    <span className={`admin-badge ${statusTone}`}>{labels[i.status]}</span>
                    <span className="admin-badge">{labels[i.kind] ?? i.kind}</span>
                    {admin && late && <span className="admin-badge account">{t("Échéance dépassée", "Overdue")}</span>}
                  </div>
                  <p style={{ marginTop: 6, marginBottom: 0, fontSize: 13 }}>
                    {i.email} · {date(i.created_at)}
                    {admin && (
                      <>
                        <br />
                        <small style={late ? { color: "var(--destructive,#b42318)", fontWeight: 650 } : { color: "var(--muted-foreground)" }}>
                          {i.kind === "support" ? t("Objectif interne : ", "Internal target: ") : t("Échéance RGPD : ", "GDPR deadline: ")}
                          {date(requestDeadline(i.created_at, i.kind))}
                        </small>
                      </>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
          {admin && (
            <div className="admin-pagination">
              <button className="button button-outline" disabled={page === 1 || busy} onClick={() => { setLoading(true); setPage((p) => p - 1); }}>
                {t("Précédent", "Previous")}
              </button>
              <span>{page} / {Math.max(1, Math.ceil(total / 25))}</span>
              <button className="button button-outline" disabled={page * 25 >= total || busy} onClick={() => { setLoading(true); setPage((p) => p + 1); }}>
                {t("Suivant", "Next")}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );

  const detailPanel = selected ? (
    <section className="panel">
      <h2>{t("Détail et échanges", "Details and conversation")}</h2>
      {detailError ? (
        <p role="alert">{t("Demande inaccessible. Actualisez pour réessayer.", "Request unavailable. Refresh to retry.")}</p>
      ) : !opened ? (
        <p role="status">{t("Chargement…", "Loading…")}</p>
      ) : (
        <>
          <div className="admin-detail-header">
            <div>
              <h3>{opened.item.subject || labels[opened.item.kind]}</h3>
              <p>{opened.item.email} · {labels[opened.item.status]}</p>
              <div className="admin-id-row">
                <span>{t("Réf.", "Ref.")}:</span> <code>{opened.item.id}</code>
              </div>
            </div>
            {admin && opened.item.email && (
              <Link href={`/admin?email=${encodeURIComponent(opened.item.email)}`} className="button button-outline small-button">
                <ExternalLink size={14} /> {t("Ouvrir le compte", "Open account")}
              </Link>
            )}
          </div>

          <p style={{ whiteSpace: "pre-wrap", marginTop: 12 }}>{opened.item.details}</p>
          {admin && <p style={{ fontSize: 13, color: "var(--muted-foreground)" }}>{t("Attribuée à :", "Assigned to:")} {opened.item.assigned_to ?? t("Personne", "Nobody")}</p>}

          {opened.messages.map((m) => (
            <article className={admin ? "admin-message " + (m.from_admin ? "from-admin" : "from-user") : undefined} key={m.id}>
              <strong>{m.from_admin ? t("Équipe assistance", "Support team") : t("Utilisateur", "User")}</strong> · {date(m.created_at)}
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.body}</p>
            </article>
          ))}

          {!admin && unread.includes(selected) && (
            <button className="button button-outline" disabled={busy} onClick={() => void markRead()}>
              {t("Marquer les réponses affichées comme lues", "Mark displayed replies as read")}
            </button>
          )}
          {!admin && opened.item.status === "completed" && (
            <p>{t("Cette demande est clôturée. Si le problème persiste, créez une nouvelle demande en indiquant cette référence.", "This request is closed. If the issue persists, create a new request quoting this reference.")}</p>
          )}
          {(admin || opened.item.status !== "completed") && (
            <form onSubmit={(e) => { e.preventDefault(); void send(admin ? "admin" : "reply"); }}>
              <fieldset disabled={busy}>
                {admin && (
                  <>
                    <label>
                      {t("Statut après action", "Status after action")}
                      <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                        {["received", "processing", "completed"].map((s) => (
                          <option key={s} value={s}>{labels[s]}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t("Attribution", "Assignment")}
                      <select value={assignment} onChange={(e) => setAssignment(e.target.value)}>
                        <option value="keep">{t("Conserver", "Keep current")}</option>
                        <option value="me">{t("Me l’attribuer", "Assign to me")}</option>
                        <option value="none">{t("Libérer", "Unassign")}</option>
                      </select>
                    </label>
                    <p>{t("Pour clôturer, expliquez la réponse apportée. Ce bouton ne supprime pas le compte.", "To close, explain the outcome. This button does not delete the account.")}</p>
                  </>
                )}
                <label>
                  {admin ? t("Réponse visible par l’utilisateur", "User-visible reply") : t("Votre réponse ou précision", "Your follow-up reply")}
                  <textarea rows={5} required={!admin || nextStatus === "completed"} minLength={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
                </label>
                <button className="button button-primary">
                  {admin ? t("Enregistrer et publier la réponse", "Save and publish reply") : t("Envoyer ma précision", "Send follow-up")}
                </button>
              </fieldset>
            </form>
          )}
          {admin && (
            <details>
              <summary>{t("Historique administratif (50 dernières actions)", "Administrative history (last 50 actions)")}</summary>
              <ul>
                {opened.history?.map((h) => (
                  <li key={h.id}>{labels[h.status]} · {date(h.created_at)} · <code>{h.actor_id}</code></li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  ) : admin ? (
    <section className="panel admin-empty-detail">
      <h2>{t("Sélectionnez une demande", "Select a request")}</h2>
      <p>{t("Les échanges, le statut et le formulaire de réponse apparaîtront ici.", "Conversation, status and reply form will appear here.")}</p>
    </section>
  ) : null;

  return (
    <section className="privacy-page">
      {!admin && !embedded && <Link href="/">← Career Studio</Link>}
      {admin ? (
        <header className="admin-page-header">
          <div className="admin-page-header-copy">
            <span className="registration-eyebrow">{t("SUPPORT & CONFORMITÉ", "SUPPORT & COMPLIANCE")}</span>
            <h1>{t("Assistance et demandes RGPD", "Support and privacy requests")}</h1>
            <p>{t("Répondez aux demandes utilisateurs et suivez les échéances RGPD. Les réponses s’affichent dans l’espace de l’utilisateur (aucun e-mail automatique).", "Reply to user requests and track GDPR deadlines. Replies appear in the user workspace (no automatic email).")}</p>
          </div>
          <div className="admin-page-header-actions">
            <button className="button button-outline" type="button" onClick={refresh} disabled={busy || loading}>
              <RefreshCw size={15} /> {t("Actualiser", "Refresh")}
            </button>
          </div>
        </header>
      ) : (
        <SupportHelpCenter authenticated onOpenTicket={openTicketFromAssistant} />
      )}

      <p role="status">{notice}</p>

      {!admin && (
        <section
          ref={ticketSectionRef}
          className={`panel support-accordion${composerOpen ? " is-open" : ""}`}
        >
          <button
            type="button"
            className="support-accordion-trigger"
            aria-expanded={composerOpen}
            onClick={() => setComposerOpen((v) => !v)}
          >
            <div className="support-accordion-head">
              <span className="support-accordion-icon" aria-hidden="true">
                <MessageSquarePlus size={18} />
              </span>
              <div>
                <span className="support-accordion-title">
                  {t("Contacter l’équipe support", "Contact support team")}
                </span>
                <span className="support-accordion-sub">
                  {t(
                    "Signalez un bug, un souci de paiement ou posez une question suivie.",
                    "Report a bug, billing issue, or submit a tracked request.",
                  )}
                </span>
              </div>
            </div>
            <span className="support-accordion-right">
              <ChevronDown size={18} className="support-accordion-chevron" aria-hidden="true" />
            </span>
          </button>

          {composerOpen && (
            <div className="support-accordion-body">
              <p style={{ margin: 0, color: "var(--muted-foreground)", fontSize: "0.92rem" }}>
                {t(
                  "Ne joignez pas de CV, de mot de passe ou de clé API. Décrivez le problème et copiez seulement la référence d’erreur utile. Cinq demandes ouvertes maximum.",
                  "Do not include a CV, password or API key. Describe the issue and copy only a useful error reference. Maximum five open requests.",
                )}
              </p>
              <form onSubmit={(e) => { e.preventDefault(); void send("create"); }}>
                <fieldset disabled={busy}>
                  <label>
                    {t("Sujet", "Subject")}
                    <input required minLength={3} maxLength={160} value={subject} onChange={(e) => setSubject(e.target.value)} />
                  </label>
                  <label>
                    {t("Description", "Description")}
                    <textarea required minLength={3} maxLength={4000} rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />
                  </label>
                  <div className="settings-actions" style={{ margin: "4px 0 0" }}>
                    <button className="button button-primary">{t("Envoyer la demande", "Submit request")}</button>
                    <Link href="/privacy/rights" className="button button-outline">
                      {t("Exercer mes droits RGPD", "Exercise my privacy rights")}
                    </Link>
                  </div>
                </fieldset>
              </form>
            </div>
          )}
        </section>
      )}

      {admin ? (
        <div className="admin-users-layout">
          {listPanel}
          {detailPanel}
        </div>
      ) : (
        <section className={`panel support-accordion${historyOpen ? " is-open" : ""}`}>
          <button
            type="button"
            className="support-accordion-trigger"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((v) => !v)}
          >
            <div className="support-accordion-head">
              <span className="support-accordion-icon" aria-hidden="true">
                <Clock size={18} />
              </span>
              <div>
                <span className="support-accordion-title">
                  {t("Historique des demandes", "Request History")}
                </span>
                <span className="support-accordion-sub">
                  {t(
                    "Consultez l’état de vos demandes et les réponses de l’équipe.",
                    "Track your open tickets and replies from our team.",
                  )}
                </span>
              </div>
            </div>
            <span className="support-accordion-right">
              {unread.length > 0 && (
                <span className="support-accordion-unread">
                  {unread.length} {t(unread.length > 1 ? "non lues" : "non lue", "unread")}
                </span>
              )}
              <span className="support-accordion-count">{items.length}</span>
              <ChevronDown size={18} className="support-accordion-chevron" aria-hidden="true" />
            </span>
          </button>

          {historyOpen && (
            <div className="support-accordion-body">
              <div className="support-history-toolbar">
                <span style={{ fontSize: "0.88rem", color: "var(--muted-foreground)" }}>
                  {t("Vos 100 dernières demandes.", "Your last 100 requests.")}
                </span>
                <button
                  className="button button-outline small-button"
                  type="button"
                  onClick={refresh}
                  disabled={busy || loading}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  {t("Actualiser", "Refresh")}
                </button>
              </div>

              {loading ? (
                <p role="status" style={{ margin: 0 }}>{t("Chargement…", "Loading…")}</p>
              ) : listError ? (
                <p role="alert" style={{ margin: 0 }}>
                  {t("Impossible de charger vos demandes. Utilisez Actualiser pour réessayer.", "Could not load your requests. Use Refresh to retry.")}
                </p>
              ) : !items.length ? (
                <div className="support-history-empty">
                  <Inbox size={22} aria-hidden="true" />
                  <p style={{ margin: 0 }}>
                    {t("Aucune demande envoyée pour le moment.", "No support requests yet.")}
                  </p>
                  <button
                    type="button"
                    className="button button-outline small-button"
                    onClick={() => {
                      setComposerOpen(true);
                      window.setTimeout(() => {
                        ticketSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }, 50);
                    }}
                  >
                    {t("Créer une demande", "Create a request")}
                  </button>
                </div>
              ) : (
                <ul className="support-history-list">
                  {items.map((i) => {
                    const statusClass =
                      i.status === "completed"
                        ? "is-completed"
                        : i.status === "processing"
                          ? "is-processing"
                          : "is-received";
                    return (
                      <li key={i.id}>
                        <button
                          type="button"
                          aria-pressed={selected === i.id}
                          className={`support-ticket-card${selected === i.id ? " is-selected" : ""}`}
                          disabled={busy}
                          onClick={() => void selectRequest(i.id)}
                        >
                          <div className="support-ticket-top">
                            <strong>{i.subject || labels[i.kind]}</strong>
                            <div className="support-ticket-meta">
                              <span className={`support-status-pill ${statusClass}`}>{labels[i.status]}</span>
                              <span className="support-accordion-count" style={{ fontWeight: 600 }}>
                                {labels[i.kind] ?? i.kind}
                              </span>
                              {unread.includes(i.id) && (
                                <span className="support-accordion-unread">
                                  {t("Nouvelle réponse", "New reply")}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="support-ticket-meta">
                            <span>{date(i.created_at)}</span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {selected && (
                <div className="support-conversation">
                  <div className="support-history-toolbar">
                    <h3 style={{ margin: 0, fontSize: "1.02rem" }}>
                      {t("Détail et échanges", "Details & conversation")}
                    </h3>
                    <button
                      type="button"
                      className="button button-quiet small-button"
                      onClick={() => setSelected("")}
                    >
                      {t("Fermer", "Close")}
                    </button>
                  </div>

                  {detailError ? (
                    <p role="alert" style={{ margin: 0 }}>
                      {t("Demande inaccessible. Actualisez pour réessayer.", "Request unavailable. Refresh to retry.")}
                    </p>
                  ) : !opened ? (
                    <p role="status" style={{ margin: 0 }}>{t("Chargement…", "Loading…")}</p>
                  ) : (
                    <>
                      <div>
                        <strong style={{ display: "block", marginBottom: 4 }}>
                          {opened.item.subject || labels[opened.item.kind]}
                        </strong>
                        <div className="support-ticket-meta">
                          <span
                            className={`support-status-pill ${
                              opened.item.status === "completed"
                                ? "is-completed"
                                : opened.item.status === "processing"
                                  ? "is-processing"
                                  : "is-received"
                            }`}
                          >
                            {labels[opened.item.status]}
                          </span>
                          <span>
                            {t("Réf.", "Ref.")}: <code>{opened.item.id.slice(0, 8)}</code>
                          </span>
                        </div>
                      </div>

                      {opened.item.details && (
                        <div className="support-msg from-user">
                          <strong style={{ fontSize: "0.84rem" }}>{t("Votre message initial", "Your initial request")}</strong>
                          <p style={{ whiteSpace: "pre-wrap", margin: "6px 0 0" }}>{opened.item.details}</p>
                        </div>
                      )}

                      {opened.messages.map((m) => (
                        <article
                          key={m.id}
                          className={`support-msg ${m.from_admin ? "from-admin" : "from-user"}`}
                        >
                          <div className="support-ticket-meta" style={{ marginBottom: 6 }}>
                            <strong style={{ color: "var(--foreground)" }}>
                              {m.from_admin ? t("Équipe Career Studio", "Career Studio team") : t("Vous", "You")}
                            </strong>
                            <span>· {date(m.created_at)}</span>
                          </div>
                          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: 0 }}>{m.body}</p>
                        </article>
                      ))}

                      {unread.includes(selected) && (
                        <div>
                          <button className="button button-outline small-button" disabled={busy} onClick={() => void markRead()}>
                            {t("Marquer les réponses comme lues", "Mark replies as read")}
                          </button>
                        </div>
                      )}

                      {opened.item.status === "completed" ? (
                        <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--muted-foreground)" }}>
                          {t(
                            "Cette demande est clôturée. Si le problème persiste, créez une nouvelle demande en indiquant cette référence.",
                            "This request is closed. If the issue persists, create a new request quoting this reference.",
                          )}
                        </p>
                      ) : (
                        <form onSubmit={(e) => { e.preventDefault(); void send("reply"); }}>
                          <fieldset disabled={busy}>
                            <label>
                              {t("Votre réponse ou précision", "Your follow-up reply")}
                              <textarea rows={4} required minLength={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
                            </label>
                            <button className="button button-primary">
                              {t("Envoyer ma précision", "Send follow-up")}
                            </button>
                          </fieldset>
                        </form>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}
      {confirmation}
    </section>
  );
}
