"use client";
import { AdminPresenceBadge, useMemberPresence } from "./admin-presence-badge";
import { AdminAccountAccess } from "./admin-account-access";
import { AdminPointActions } from "./admin-point-actions";
import { useEffect, useRef, useState } from "react";
import { Copy, Check, RefreshCw } from "lucide-react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import { actionLabel } from "@/lib/points/catalog";

type User = {
  access_mode: "active" | "ai" | "account";
  id: string;
  email: string | null;
  name: string;
  role: string;
  created_at: string;
  last_sign_in_at: string | null;
  suspended: boolean;
  banned_until: string | null;
};
type Directory = { users: User[]; total: number; page: number; pageSize: number };
type Detail = {
  user: User;
  wallet: {
    initialized: boolean;
    balance: number;
    reserved: number;
    operations: { id: string; action: string; price: number; state: string; created_at: string }[];
    history: { id: number; kind: string; amount: number; description: string; created_at: string }[];
  };
};
type DetailTab = "access" | "points" | "history";

export function AdminUsers({ initialSearch = "" }: { initialSearch?: string }) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [accessDirty, setAccessDirty] = useState(false);
  const [pointsDirty, setPointsDirty] = useState(false);
  const [accessBusy, setAccessBusy] = useState(false);
  const [pointsBusy, setPointsBusy] = useState(false);
  const detailDirty = accessDirty || pointsDirty;
  const detailBusy = accessBusy || pointsBusy;

  const [detailTab, setDetailTab] = useState<DetailTab>("access");
  const [copiedId, setCopiedId] = useState(false);

  async function canLeaveDetail() {
    if (detailBusy) return false;
    if (!detailDirty) return true;
    return confirm({
      title: t("Abandonner les modifications non enregistrées ?", "Discard unsaved changes?"),
      description: t("Vos saisies sur cette fiche utilisateur seront perdues.", "Your edits on this user record will be lost."),
      action: t("Abandonner", "Discard"),
    });
  }

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (detailDirty || detailBusy) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [detailDirty, detailBusy]);

  const detailRef = useRef<HTMLElement>(null);
  const autoSelectedRef = useRef(false);

  const [actionNotice, setActionNotice] = useState("");
  const [search, setSearch] = useState(initialSearch);
  const [query, setQuery] = useState(initialSearch);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);

  useEffect(() => {
    if (selected && detailRef.current && window.matchMedia("(max-width:1100px)").matches) {
      detailRef.current.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
    }
  }, [selected]);

  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState(false);
  const [detailError, setDetailError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/users?q=${encodeURIComponent(query)}&page=${page}`, { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = (await r.json()) as Directory;
        if (!controller.signal.aborted) {
          setDirectory(data);
          setError(false);
          // Auto-select when arriving with an email filter or when exactly 1 match exists.
          if (!autoSelectedRef.current && initialSearch.trim() && data.users.length > 0) {
            const exact = data.users.find((u) => u.email?.toLowerCase() === initialSearch.trim().toLowerCase());
            const pick = exact ?? (data.users.length === 1 ? data.users[0] : null);
            if (pick) {
              autoSelectedRef.current = true;
              setSelected(pick.id);
              setDetailLoading(true);
            }
          }
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, page, refresh, initialSearch]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    fetch(`/api/admin/users?user=${encodeURIComponent(selected)}`, { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = (await r.json()) as Detail;
        if (!controller.signal.aborted) {
          setDetail(data);
          setDetailError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setDetailError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [selected, refresh]);

  const presence = useMemberPresence(directory?.users.map((user) => user.id) ?? [], "id", refresh);
  const date = (value: string | null) => (value ? new Date(value).toLocaleString(locale) : t("Jamais", "Never"));

  function reload() {
    setLoading(true);
    setError(false);
    if (selected) {
      setDetailLoading(true);
      setDetailError(false);
    }
    setRefresh((v) => v + 1);
  }

  function copyUserId(id: string) {
    void navigator.clipboard?.writeText(id);
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 1800);
  }

  return (
    <main className="privacy-page">
      <header className="admin-page-header">
        <div className="admin-page-header-copy">
          <span className="registration-eyebrow">{t("ANNUAIRE & PORTEFEUILLES", "DIRECTORY & WALLETS")}</span>
          <h1>{t("Comptes et points", "Accounts and points")}</h1>
          <p>{t("Recherchez un compte, sélectionnez sa fiche puis gérez ses accès, ses points ou son historique. Chaque action est confirmée et journalisée.", "Find an account, select its record, then manage access, points or history. Every action is confirmed and logged.")}</p>
        </div>
        <div className="admin-page-header-actions">
          <button
            type="button"
            className="button button-outline"
            disabled={loading || detailBusy}
            onClick={() => void canLeaveDetail().then((ok) => { if (ok) { setAccessDirty(false); setPointsDirty(false); reload(); } })}
          >
            <RefreshCw size={15} /> {t("Actualiser", "Refresh")}
          </button>
        </div>
      </header>

      <p role="status">{actionNotice}</p>

      <div className="admin-users-layout">
        <section className="panel">
          <h2>{t("Rechercher un utilisateur", "Find a user")}</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void canLeaveDetail().then((ok) => {
                if (!ok) return;
                setAccessDirty(false);
                setPointsDirty(false);
                setLoading(true);
                setError(false);
                setQuery(search.trim());
                setPage(1);
                setSelected(null);
                setDetail(null);
                setRefresh((v) => v + 1);
              });
            }}
          >
            <label>
              {t("Nom, e-mail ou identifiant", "Name, email or ID")}
              <input placeholder={t("Ex. nom ou adresse e-mail", "E.g. name or email address")} value={search} onChange={(e) => setSearch(e.target.value)} maxLength={200} />
            </label>
            <div className="admin-search-actions">
              <button className="button button-primary" disabled={loading}>{t("Rechercher", "Search")}</button>
              {query && (
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => {
                    setSearch("");
                    setQuery("");
                    setPage(1);
                    setLoading(true);
                    setRefresh((v) => v + 1);
                  }}
                >
                  {t("Effacer", "Clear")}
                </button>
              )}
            </div>
          </form>

          {loading ? (
            <p role="status">{t("Chargement…", "Loading…")}</p>
          ) : error ? (
            <p role="alert">{t("Annuaire indisponible. Vérifiez la migration et la clé serveur, puis réessayez.", "Directory unavailable. Check the migration and server key, then retry.")}</p>
          ) : (
            directory && (
              <>
                <p className="admin-result-count">{directory.total} {t("utilisateurs", "users")}</p>
                <ul className="admin-users-list">
                  {directory.users.map((user) => (
                    <li key={user.id}>
                      <button
                        type="button"
                        className="admin-user-row"
                        disabled={detailBusy}
                        aria-pressed={selected === user.id}
                        onClick={() => {
                          if (selected === user.id) return;
                          void canLeaveDetail().then((ok) => {
                            if (!ok) return;
                            setAccessDirty(false);
                            setPointsDirty(false);
                            setSelected(user.id);
                            setDetail(null);
                            setDetailError(false);
                            setDetailLoading(true);
                          });
                        }}
                      >
                        <strong>{user.name || user.email || user.id}</strong>
                        <small>{user.email}</small>
                        <AdminPresenceBadge online={presence[user.id]?.online} balance={presence[user.id]?.balance} />
                        <span className={"admin-badge " + (user.suspended ? "account" : user.access_mode)}>
                          {user.suspended || user.access_mode === "account"
                            ? t("Compte suspendu", "Account suspended")
                            : user.access_mode === "ai"
                              ? t("IA suspendue", "AI suspended")
                              : t("Accès autorisé", "Access allowed")}
                        </span>
                        {user.role === "admin" && <small>{t("Administrateur", "Administrator")}</small>}
                      </button>
                    </li>
                  ))}
                </ul>
                {directory.total === 0 && <p>{t("Aucun résultat.", "No results.")}</p>}
                <div className="admin-pagination">
                  <button className="button button-outline" disabled={page === 1} onClick={() => { setLoading(true); setPage((p) => p - 1); }}>
                    {t("Précédent", "Previous")}
                  </button>
                  <span>{t("Page", "Page")} {page} / {Math.max(1, Math.ceil(directory.total / directory.pageSize))}</span>
                  <button className="button button-outline" disabled={page * directory.pageSize >= directory.total} onClick={() => { setLoading(true); setPage((p) => p + 1); }}>
                    {t("Suivant", "Next")}
                  </button>
                </div>
              </>
            )
          )}
        </section>

        {!selected && (
          <section className="panel admin-empty-detail">
            <h2>{t("Sélectionnez un compte", "Select an account")}</h2>
            <p>{t("Sa fiche, ses accès et son portefeuille apparaîtront ici.", "Account details, access controls and wallet will appear here.")}</p>
          </section>
        )}

        {selected && (
          <section ref={detailRef} className="panel admin-detail" aria-label={t("Fiche utilisateur", "User details")} aria-busy={detailLoading}>
            {detailLoading ? (
              <p role="status">{t("Chargement de la fiche…", "Loading details…")}</p>
            ) : detailError ? (
              <p role="alert">{t("Fiche indisponible. Utilisez Actualiser pour réessayer.", "Details unavailable. Use Refresh to retry.")}</p>
            ) : (
              detail && (
                <>
                  <div className="admin-detail-header">
                    <div>
                      <h2>{detail.user.name || detail.user.email}</h2>
                      <p>{detail.user.email}</p>
                      <div className="admin-id-row">
                        <code>{detail.user.id}</code>
                        <button type="button" className="button button-outline small-button" onClick={() => copyUserId(detail.user.id)}>
                          {copiedId ? <Check size={13} /> : <Copy size={13} />} {copiedId ? t("Copié", "Copied") : t("Copier ID", "Copy ID")}
                        </button>
                      </div>
                    </div>
                    <div className="admin-member-indicators">
                      <AdminPresenceBadge online={presence[detail.user.id]?.online} balance={detail.wallet.initialized ? detail.wallet.balance : undefined} />
                      <span className={"admin-badge " + (detail.user.suspended ? "account" : detail.user.access_mode)}>
                        {detail.user.suspended || detail.user.access_mode === "account"
                          ? t("Compte suspendu", "Account suspended")
                          : detail.user.access_mode === "ai"
                            ? t("IA suspendue", "AI suspended")
                            : t("Accès actif", "Active access")}
                      </span>
                    </div>
                  </div>

                  <div className="admin-tabs" role="tablist" aria-label={t("Sections de la fiche", "Account detail sections")}>
                    <button type="button" role="tab" className="admin-tab" aria-selected={detailTab === "access"} onClick={() => setDetailTab("access")}>
                      {t("Profil & Accès", "Profile & Access")}
                    </button>
                    <button type="button" role="tab" className="admin-tab" aria-selected={detailTab === "points"} onClick={() => setDetailTab("points")}>
                      {t("Portefeuille & Points", "Wallet & Points")} ({detail.wallet.initialized ? `${detail.wallet.balance} pts` : "—"})
                    </button>
                    <button type="button" role="tab" className="admin-tab" aria-selected={detailTab === "history"} onClick={() => setDetailTab("history")}>
                      {t("Historique", "History")} ({detail.wallet.operations.length})
                    </button>
                  </div>

                  <div hidden={detailTab !== "access"}>
                    <p>
                      <strong>{t("Inscription :", "Registered:")}</strong> {date(detail.user.created_at)}
                      <br />
                      <strong>{t("Dernière connexion :", "Last sign-in:")}</strong> {date(detail.user.last_sign_in_at)}
                      <br />
                      <strong>{t("Statut d’authentification :", "Auth status:")}</strong>{" "}
                      {detail.user.suspended
                        ? t("Suspendu jusqu’au ", "Suspended until ") + date(detail.user.banned_until)
                        : t("Actif", "Active")}
                    </p>
                    <AdminAccountAccess
                      onBusyChange={setAccessBusy}
                      onDirtyChange={setAccessDirty}
                      key={"access:" + detail.user.id}
                      userId={detail.user.id}
                      protectedAccount={detail.user.role === "admin"}
                      onChanged={() => {
                        setAccessDirty(false);
                        setActionNotice(t("Accès mis à jour pour ", "Access updated for ") + (detail.user.email || detail.user.id));
                        reload();
                      }}
                    />
                  </div>

                  <div hidden={detailTab !== "points"}>
                    <h3>{t("Portefeuille", "Wallet")}</h3>
                    {detail.wallet.initialized ? (
                      <p className="admin-wallet">
                        <strong>{detail.wallet.balance} points</strong> · {detail.wallet.reserved} {t("réservés", "reserved")}
                      </p>
                    ) : (
                      <p>{t("Portefeuille non initialisé. Cette consultation n’attribue aucun point.", "Wallet not initialized. Viewing it does not award points.")}</p>
                    )}
                    <AdminPointActions
                      onBusyChange={setPointsBusy}
                      onDirtyChange={setPointsDirty}
                      key={detail.user.id}
                      userId={detail.user.id}
                      email={detail.user.email || detail.user.id}
                      initialized={detail.wallet.initialized}
                      operations={detail.wallet.operations}
                      onChanged={() => {
                        setPointsDirty(false);
                        setActionNotice(t("Action enregistrée pour ", "Action recorded for ") + (detail.user.email || detail.user.id));
                        reload();
                      }}
                    />
                  </div>

                  <div hidden={detailTab !== "history"}>
                    <h3>{t("25 dernières opérations IA", "Last 25 AI operations")}</h3>
                    {!detail.wallet.operations.length && <p>{t("Aucune opération.", "No operations.")}</p>}
                    <ul>
                      {detail.wallet.operations.map((o) => (
                        <li key={o.id}>
                          <strong>{actionLabel(o.action, locale)}</strong> · {o.price} points ·{" "}
                          <span className={`admin-badge ${o.state === "succeeded" ? "active" : o.state === "failed" ? "account" : "ai"}`}>
                            {o.state === "succeeded" ? t("Réussie", "Succeeded") : o.state === "failed" ? t("Échouée", "Failed") : t("Réservée", "Reserved")}
                          </span>
                          <br />
                          <small>{date(o.created_at)}</small>
                        </li>
                      ))}
                    </ul>
                    <h3>{t("25 derniers mouvements de points", "Last 25 point movements")}</h3>
                    {!detail.wallet.history.length && <p>{t("Aucun mouvement.", "No movements.")}</p>}
                    <ul>
                      {detail.wallet.history.map((h) => (
                        <li key={h.id}>
                          <strong>{h.amount > 0 ? "+" : ""}{h.amount}</strong> · {h.description} · <small>{date(h.created_at)}</small>
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )
            )}
          </section>
        )}
      </div>
      {confirmation}
    </main>
  );
}
