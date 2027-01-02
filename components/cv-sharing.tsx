"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  KeyRound,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Shield,
  ShieldOff,
} from "lucide-react";
import { DocumentChecklist } from "@/components/document-checklist";
import { preExportWarnings, type ExportWarning } from "@/lib/career/pre-export";
import { useConfirmAction } from "@/components/confirm-action";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AiConfirmationNotice } from "@/components/ai-confirmation-notice";
import { confirmationMarkers } from "@/lib/ai/confirmations";
import { SharedDocuments } from "@/components/shared-documents";
import { usePreferences } from "@/components/preferences";
import { ShareHubDialog, type ShareHubTarget, type ShareHubView } from "@/components/share-hub-dialog";
import {
  buildSharedCv,
  detectFreeTextContactDetails,
  SHARE_FIELDS,
  SHARE_PRESETS,
  shareStatus,
  usesApplication,
  type CvShare,
  type SharedCv,
  type ShareSettings,
} from "@/lib/career/sharing";
import {
  CV_STRUCTURES,
  CV_THEMES,
  DOCUMENT_LANGUAGE_NAMES,
  applicationLabel,
  type DocumentLanguage,
  type Application,
  type ApplicationSummary,
} from "@/lib/career/applications";
import { loadApplication } from "@/app/actions/applications";
import {
  checkCvShareStatus,
  deactivateCvShare,
  listCvShares,
  publishCv,
  reactivateCvShare,
  renameCvShare,
  updateCvShareAccess,
} from "@/app/actions/sharing";
import {
  documentModeLabel,
  formatDocumentShareTitle,
  resolveDocumentLinkState,
  resolveDocumentSourceState,
  shouldShowMissingSourceReassurance,
  type DocumentLinkState,
} from "@/lib/sharing/status-model";
import { DEFAULT_CLIENT_SHARING_FLAGS, type SharingFeatureFlags } from "@/lib/sharing/feature-flags";
import type { CareerData } from "@/lib/career/types";
import type { TailoredCv } from "@/lib/ai/schemas";

const labels = {
  drivingLicense: "Driving licence",
  email: "Email",
  phone: "Phone",
  location: "Location",
  website: "Website",
  linkedin: "LinkedIn",
  summary: "Profile",
  experiences: "Experience",
  education: "Education",
  skills: "Skills",
  credentials: "Certificates",
  hobbies: "Hobbies & interests",
};

type FilterState = "all" | "active" | "expired" | "disabled";

export function CvSharing({
  presentation = "dialog",
  initialMode = "create",
  sourceApplication,
  applications,
  letterOutdated,
  data,
  outdated,
  onClose,
}: {
  sourceApplication: Application;
  applications: ApplicationSummary[];
  presentation?: "dialog" | "page";
  initialMode?: "list" | "create";
  letter: string;
  letterOutdated: boolean;
  data: CareerData;
  tailored: TailoredCv | null;
  theme: string;
  structure: string;
  linkedinQr: boolean;
  language: DocumentLanguage;
  applicationId: string;
  outdated: boolean;
  onClose: () => void;
}) {
  const { t, locale } = usePreferences();
  const fr = locale === "fr";
  const tx = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [flags, setFlags] = useState<SharingFeatureFlags>(DEFAULT_CLIENT_SHARING_FLAGS);
  const [selectedSource, setSource] = useState(sourceApplication);
  const [dirty, setDirty] = useState(false);
  const source = !dirty && selectedSource.id === sourceApplication.id ? sourceApplication : selectedSource;
  const [sourceLoading, setSourceLoading] = useState(false);
  const {
    id: applicationId,
    letterText: letter,
    tailoredCv: tailored,
    cvTheme: theme,
    cvStructure: structure,
    showLinkedinQr: linkedinQr,
    documentLanguage: language,
  } = source;

  const [panel, setPanel] = useState<"list" | "create">(initialMode);
  const [documentMode, setDocumentMode] = useState<"cv" | "letter" | "both">("cv");
  const [options, setOptions] = useState(SHARE_PRESETS.minimal);
  const [kind, setKind] = useState(tailored ? "tailored" : "general");
  const [label, setLabel] = useState(() => applicationLabel(sourceApplication) || "");
  const [expiryPreset, setExpiryPreset] = useState<"none" | "7" | "30" | "90" | "custom">("none");
  const [customExpiry, setCustomExpiry] = useState("");
  const [createPasscode, setCreatePasscode] = useState("");
  const [target, setTarget] = useState("");

  const [shares, setShares] = useState<CvShare[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [justCreated, setJustCreated] = useState<CvShare | null>(null);

  // Search & filter state (preserved across views)
  const [searchQuery, setSearchQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<FilterState>("all");

  // Per-row interactive states
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revealedUrlIds, setRevealedUrlIds] = useState<Set<string>>(() => new Set());
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingShare, setRenamingShare] = useState<{ id: string; value: string } | null>(null);

  // Share Hub modal state
  const [hubState, setHubState] = useState<{ share: CvShare; view: ShareHubView } | null>(null);
  const [analyticsCounts, setAnalyticsCounts] = useState<Record<string, { views: number; pdfClicks: number }>>({});

  // Review confirmation dialog
  const [review, setReview] = useState<{
    input: { id?: string; label: string; snapshot: SharedCv; settings: ShareSettings; expiresAt?: string | null; passcode?: string };
    warnings: ExportWarning[];
    isUpdate: boolean;
  } | null>(null);

  const submitLockRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/sharing/config", { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.flags) setFlags(d.flags);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function reloadShares() {
    setLoading(true);
    setLoadError(false);
    setError("");
    try {
      const result = await listCvShares();
      if (result.ok) {
        setShares(result.shares);
      } else {
        setLoadError(true);
        setError(result.error);
      }
    } catch {
      setLoadError(true);
      setError("Sharing could not be saved. Check your connection and the database migration.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void listCvShares()
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setShares(result.shares);
          setLoadError(false);
        } else {
          setLoadError(true);
          setError(result.error);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(true);
          setError("Sharing could not be saved. Check your connection and the database migration.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load summary analytics counts when enabled
  useEffect(() => {
    if (!flags.showcaseAnalyticsEnabled || shares.length === 0) return;
    let cancelled = false;
    void fetch("/api/shared-cv-audience?summary=true&days=30", { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.enabled && d?.counts) setAnalyticsCounts(d.counts);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [flags.showcaseAnalyticsEnabled, shares.length]);

  async function chooseSource(id: string) {
    if (id === source.id) return;
    setSourceLoading(true);
    setError("");
    const next = id === sourceApplication.id ? sourceApplication : await loadApplication(id).catch(() => null);
    setSourceLoading(false);
    if (!next) {
      setError("This application could not be opened.");
      return;
    }
    setSource(next);
    setKind(next.tailoredCv ? "tailored" : "general");
    setDocumentMode("cv");
    setLabel(applicationLabel(next) || "");
    setDirty(true);
  }

  const settings = useMemo<ShareSettings>(() => {
    const effectiveKind = kind === "tailored" && tailored ? "tailored" : "general";
    return {
      documentMode,
      kind: effectiveKind,
      options,
      display: {
        cvLayout: source.cvLayout,
        locale: language,
        theme: CV_THEMES.find((value) => value === theme) ?? "cobalt",
        structure: CV_STRUCTURES.find((value) => value === structure) ?? "single",
        linkedinQr,
      },
      applicationId: usesApplication({ documentMode, kind: effectiveKind }) ? applicationId : null,
    };
  }, [kind, tailored, documentMode, options, language, theme, structure, linkedinQr, applicationId, source.cvLayout]);

  const snapshot = useMemo(() => {
    try {
      return buildSharedCv(
        data,
        settings.options,
        settings.display,
        settings.kind === "tailored" ? tailored : null,
        settings.documentMode,
        letter,
      );
    } catch {
      return null;
    }
  }, [data, settings, tailored, letter]);

  const freeTextContacts = useMemo(
    () => (snapshot ? detectFreeTextContactDetails(snapshot, settings.options) : []),
    [snapshot, settings.options],
  );

  const knownAppIds = useMemo(() => new Set(applications.map((a) => a.id)), [applications]);
  const appById = useMemo(() => new Map(applications.map((a) => [a.id, a])), [applications]);

  const statuses = useMemo(
    () => new Map(shares.map((share) => [share.id, shareStatus(share, { data, applicationId, tailored, letter })])),
    [shares, data, applicationId, tailored, letter],
  );

  function computeCreateExpiryIso(): string | null {
    if (!flags.shareExpiryEnabled || expiryPreset === "none") return null;
    if (expiryPreset === "7" || expiryPreset === "30" || expiryPreset === "90") {
      return new Date(Date.now() + Number(expiryPreset) * 86_400_000).toISOString();
    }
    if (!customExpiry) return null;
    const ms = Date.parse(customExpiry);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }

  function reviewPublication(input: {
    id?: string;
    label: string;
    snapshot: SharedCv;
    settings: ShareSettings;
    expiresAt?: string | null;
    passcode?: string;
  }) {
    const { snapshot: next, settings: config } = input;
    const warnings = preExportWarnings({
      mode: config.documentMode,
      profile: next.profile,
      letterText: next.letter,
      cvPages: null,
      checkCvLength: false,
      hiddenContactFields: ["email", "phone", "location"].filter(
        (field) => !config.options[field as "email" | "phone" | "location"],
      ),
      cvConfirmations: config.kind === "tailored" ? tailored?.confirmations : [],
      letterConfirmations: source.letterConfirmations ?? [],
      cvOutdated: config.kind === "tailored" && source.id === sourceApplication.id && outdated,
      letterOutdated: source.id === sourceApplication.id && letterOutdated,
      company: source.company,
      otherCompanies: applications.filter((item) => item.id !== source.id).map((item) => item.company),
      employers: data.experiences.map((item) => item.company),
    });
    setReview({ input, warnings, isUpdate: Boolean(input.id) });
  }

  async function save(
    input: {
      id?: string;
      label: string;
      snapshot: SharedCv;
      settings: ShareSettings;
      expiresAt?: string | null;
      passcode?: string;
    },
    done: string,
  ): Promise<CvShare | null> {
    if (submitLockRef.current) return null;
    submitLockRef.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await publishCv(input);
      if (!result.ok) {
        setError(result.error);
        return null;
      }
      setShares((list) => [result.share, ...list.filter((item) => item.id !== result.share.id)]);
      setNotice(done);
      return result.share;
    } catch {
      setError("Sharing could not be saved. Check your connection and the database migration.");
      return null;
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  }

  async function confirmPublication() {
    if (!review || busy || submitLockRef.current) return;
    const saved = await save(
      review.input,
      review.isUpdate
        ? tx("Version publiée mise à jour sur le même lien.", "Published version updated on the same link.")
        : tx("Lien créé. Vous pouvez le copier ou le partager ci-dessous.", "Link created. You can copy or share it below."),
    );
    if (saved) {
      setReview(null);
      setTarget("");
      setCreatePasscode("");
      setExpiryPreset("none");
      setCustomExpiry("");
      setJustCreated(saved);
      setPanel("list");
      setDirty(false);
    }
  }

  function publish() {
    if (!snapshot) return;
    const effectiveLabel =
      label.trim() ||
      applicationLabel(source) ||
      `${documentModeLabel(documentMode, locale)} · ${new Date().toLocaleDateString(fr ? "fr-FR" : "en-GB", { day: "numeric", month: "short" })}`;
    reviewPublication({
      id: target || undefined,
      label: effectiveLabel,
      snapshot,
      settings,
      expiresAt: computeCreateExpiryIso(),
      passcode: flags.sharePasscodeEnabled && createPasscode.trim() ? createPasscode.trim() : undefined,
    });
  }

  function update(share: CvShare, next: { snapshot: SharedCv; settings: ShareSettings }) {
    reviewPublication({ id: share.id, label: share.label, ...next });
  }

  async function deactivate(share: CvShare) {
    const ok = await confirm({
      title: tx("Désactiver le lien", "Disable link"),
      subject: displayTitleFor(share),
      description: tx(
        "Désactiver ce lien coupe immédiatement l’accès en ligne. Les copies PDF déjà téléchargées restent chez leurs destinataires.",
        "Disabling this link immediately stops online access. PDF copies already downloaded remain with recipients.",
      ),
      action: tx("Désactiver le lien", "Disable link"),
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await deactivateCvShare(share.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setShares((list) => list.map((item) => (item.id === share.id ? { ...item, active: false } : item)));
      if (target === share.id) setTarget("");
      setOpenMenuId(null);
    } catch {
      setError("Sharing could not be saved. Check your connection and the database migration.");
    } finally {
      setBusy(false);
    }
  }

  async function reactivate(share: CvShare) {
    const linkState = resolveDocumentLinkState({ active: share.active, expiresAt: share.expires_at });
    if (linkState === "expired") {
      setHubState({ share, view: "access" });
      return;
    }
    const ok = await confirm({
      title: tx("Réactiver le lien", "Reactivate link"),
      subject: displayTitleFor(share),
      description: tx(
        "Réactiver ce lien rendra de nouveau accessible la version précédemment publiée à la même adresse. Vos brouillons actuels ne seront pas publiés.",
        "Reactivating this link restores access to the previously published version at the same address. Your current drafts will not be published.",
      ),
      action: tx("Réactiver le lien", "Reactivate link"),
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await reactivateCvShare(share.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setShares((list) => list.map((item) => (item.id === share.id ? { ...item, active: true } : item)));
      setNotice(tx("Lien réactivé. Son adresse et son contenu publié sont inchangés.", "Link reactivated. Its address and published content are unchanged."));
    } catch {
      setError("Sharing could not be saved. Check your connection and the database migration.");
    } finally {
      setBusy(false);
    }
  }

  async function submitRename() {
    if (!renamingShare || !renamingShare.value.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await renameCvShare(renamingShare.id, renamingShare.value.trim());
      if (!res.ok) {
        setError(res.error);
      } else {
        setShares((list) => list.map((s) => (s.id === res.share.id ? res.share : s)));
        setRenamingShare(null);
      }
    } finally {
      setBusy(false);
    }
  }

  function urlOf(share: CvShare) {
    return typeof window === "undefined" ? `/cv/${share.token}` : `${window.location.origin}/cv/${share.token}`;
  }

  function displayTitleFor(share: CvShare) {
    const app = share.settings?.applicationId ? appById.get(share.settings.applicationId) : null;
    return formatDocumentShareTitle({
      label: share.label,
      candidateName: data.profile.name,
      documentMode: share.settings?.documentMode ?? "cv",
      publishedAt: share.published_at || share.updated_at,
      application: app ?? null,
      locale,
    });
  }

  async function copyShareLink(share: CvShare) {
    try {
      await navigator.clipboard.writeText(urlOf(share));
      setCopiedId(share.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === share.id ? null : prev)), 2600);
    } catch {
      // Clipboard blocked: reveal URL input for immediate manual copy.
      setRevealedUrlIds((prev) => new Set(prev).add(share.id));
    }
  }

  function toggleRevealUrl(id: string) {
    setRevealedUrlIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const enrichedShares = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase();
    return shares
      .map((share) => {
        const linkState = resolveDocumentLinkState({
          active: share.active,
          expiresAt: share.expires_at,
        });
        const base = statuses.get(share.id);
        const sourceState = resolveDocumentSourceState({
          baseState: base?.state ?? "legacy",
          applicationId: share.settings?.applicationId,
          knownApplicationIds: knownAppIds,
        });
        const app = share.settings?.applicationId ? appById.get(share.settings.applicationId) : null;
        const title = displayTitleFor(share);
        return { share, linkState, sourceState, base, app, title };
      })
      .filter((entry) => {
        if (stateFilter !== "all" && entry.linkState !== stateFilter) return false;
        if (!q) return true;
        const hay = [
          entry.title,
          entry.share.label,
          entry.app?.jobTitle ?? "",
          entry.app?.company ?? "",
          entry.app?.name ?? "",
        ]
          .join(" ")
          .toLocaleLowerCase();
        return hay.includes(q);
      });
  }, [shares, searchQuery, stateFilter, statuses, knownAppIds, appById, locale, data.profile.name]); // eslint-disable-line react-hooks/exhaustive-deps

  function buildHubTarget(share: CvShare): ShareHubTarget {
    const linkState = resolveDocumentLinkState({ active: share.active, expiresAt: share.expires_at });
    const modeLabel = documentModeLabel(share.settings?.documentMode ?? "cv", locale);
    const pubDate = new Date(share.published_at || share.updated_at).toLocaleDateString(fr ? "fr-FR" : "en-GB", {
      day: "numeric",
      month: "long",
    });
    const expDate =
      share.expires_at && Number.isFinite(Date.parse(share.expires_at))
        ? new Date(share.expires_at).toLocaleDateString(fr ? "fr-FR" : "en-GB", { day: "numeric", month: "long" })
        : null;
    const subtitle = [
      modeLabel,
      tx(`Publié le ${pubDate}`, `Published on ${pubDate}`),
      expDate ? tx(`Expire le ${expDate}`, `Expires on ${expDate}`) : null,
    ]
      .filter(Boolean)
      .join(" · ");

    return {
      kind: "document",
      id: share.id,
      token: share.token,
      title: displayTitleFor(share),
      subtitle,
      state: linkState,
      publishedAt: share.published_at || share.updated_at,
      expiresAt: share.expires_at,
      passcodeProtected: share.has_passcode,
      onRecheck: async (): Promise<DocumentLinkState> => {
        const fresh = await checkCvShareStatus(share.id);
        if (!fresh.ok) return "unavailable";
        if (!fresh.share) return "disabled";
        setShares((list) => list.map((s) => (s.id === fresh.share!.id ? fresh.share! : s)));
        return resolveDocumentLinkState({ active: fresh.share.active, expiresAt: fresh.share.expires_at });
      },
      onUpdateAccess: async (input) => {
        const res = await updateCvShareAccess({ id: share.id, ...input });
        if (!res.ok) return { ok: false, error: res.error };
        setShares((list) => list.map((s) => (s.id === res.share.id ? res.share : s)));
        setHubState((prev) => (prev ? { ...prev, share: res.share } : null));
        return { ok: true };
      },
      onDisable: async () => {
        await deactivate(share);
      },
    };
  }

  const tzLabel = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris" : "Europe/Paris";
  const shortDate = (iso: string) =>
    new Date(iso).toLocaleDateString(fr ? "fr-FR" : "en-GB", { day: "numeric", month: "short" });

  const content = (
    <div
      className="sharing-content"
      onChangeCapture={() => {
        if (panel === "create") {
          if (!dirty) setSource(source);
          setDirty(true);
        }
      }}
    >
      {presentation === "dialog" && (
        <DialogHeader>
          <DialogTitle>{tx(panel === "list" ? "Documents partagés" : "Créer un lien de partage", panel === "list" ? "Shared documents" : "Create a sharing link")}</DialogTitle>
          <DialogDescription>
            {tx(
              "Toute personne disposant du lien peut consulter la version publiée sans compte. Modifier votre dossier de travail ne modifie jamais un lien existant sans votre confirmation.",
              "Anyone with the link can view the published version without an account. Editing your working dossier never updates an existing link without your confirmation.",
            )}
          </DialogDescription>
        </DialogHeader>
      )}

      {panel === "list" && (
        <>
          <div className="sharing-list-topbar">
            <div className="sharing-list-heading">
              <h2>
                {tx("Documents partagés", "Shared documents")}{" "}
                <span className="sharing-count-badge">({shares.length})</span>
              </h2>
            </div>
            <button
              type="button"
              className="button button-primary"
              disabled={busy}
              onClick={() => {
                setTarget("");
                setJustCreated(null);
                setLabel(applicationLabel(source) || "");
                setPanel("create");
              }}
            >
              <Plus size={16} aria-hidden="true" />
              {tx("Créer un lien", "Create a link")}
            </button>
          </div>

          <details className="share-help">
            <summary>{tx("Comment fonctionne le partage ?", "How sharing works")}</summary>
            <p className="field-help">
              {tx(
                "Chaque lien fige une version précise de votre CV et/ou de votre lettre. Les notes privées, textes importés et historiques ne sont jamais inclus. Désactiver un lien coupe immédiatement l’accès en ligne ; les copies PDF déjà téléchargées restent chez leurs destinataires.",
                "Each link freezes a specific version of your CV and/or cover letter. Private notes, imported sources, and history are never included. Disabling a link stops online access immediately; PDF copies already downloaded remain with recipients.",
              )}
            </p>
          </details>

          {justCreated && (
            <div className="sharing-created-banner" role="status">
              <div>
                <strong>{tx("Lien prêt à être partagé", "Link ready to share")}</strong>
                <p>{displayTitleFor(justCreated)}</p>
              </div>
              <div className="sharing-row-actions">
                <button
                  type="button"
                  className="button button-primary small-button"
                  onClick={() => void copyShareLink(justCreated)}
                >
                  {copiedId === justCreated.id ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                  {copiedId === justCreated.id ? tx("Copié", "Copied") : tx("Copier le lien", "Copy link")}
                </button>
                <button
                  type="button"
                  className="button button-outline small-button"
                  onClick={() => setHubState({ share: justCreated, view: "hub" })}
                >
                  <Share2 size={15} aria-hidden="true" />
                  {tx("Partager", "Share")}
                </button>
              </div>
            </div>
          )}

          {shares.length > 0 && (
            <div className="sharing-filters-bar">
              <label className="sharing-search-field">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={tx("Rechercher un poste ou une entreprise…", "Search a role or company…")}
                  aria-label={tx("Rechercher un document partagé", "Search shared documents")}
                />
              </label>
              <label className="sharing-state-select">
                <span className="visually-hidden">{tx("Filtrer par état", "Filter by status")}</span>
                <select
                  value={stateFilter}
                  onChange={(e) => setStateFilter(e.target.value as FilterState)}
                  aria-label={tx("État", "Status")}
                >
                  <option value="all">{tx("Tous les états", "All statuses")}</option>
                  <option value="active">{tx("Actifs", "Active")}</option>
                  <option value="expired">{tx("Expirés", "Expired")}</option>
                  <option value="disabled">{tx("Désactivés", "Disabled")}</option>
                </select>
              </label>
            </div>
          )}

          {loading && <p role="status" className="field-help">{tx("Chargement…", "Loading…")}</p>}

          {!loading && loadError && (
            <div className="sharing-empty-state is-error" role="alert">
              <p>{tx("Impossible de charger vos liens partagés pour le moment.", "Could not load your shared links right now.")}</p>
              <button type="button" className="button button-outline" onClick={() => void reloadShares()}>
                <RefreshCw size={15} aria-hidden="true" />
                {tx("Réessayer", "Retry")}
              </button>
            </div>
          )}

          {!loading && !loadError && shares.length === 0 && (
            <div className="sharing-empty-state">
              <p><strong>{tx("Aucun lien créé", "No links created yet")}</strong></p>
              <p className="field-help">
                {tx(
                  "Créez votre premier lien pour envoyer une version précise de votre CV ou de votre lettre à une entreprise.",
                  "Create your first link to send a specific version of your CV or cover letter to a company.",
                )}
              </p>
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  setTarget("");
                  setLabel(applicationLabel(source) || "");
                  setPanel("create");
                }}
              >
                <Plus size={16} aria-hidden="true" />
                {tx("Créer un lien", "Create a link")}
              </button>
            </div>
          )}

          {!loading && !loadError && shares.length > 0 && enrichedShares.length === 0 && (
            <div className="sharing-empty-state">
              <p><strong>{tx("Aucun résultat", "No results")}</strong></p>
              <button
                type="button"
                className="button button-outline small-button"
                onClick={() => {
                  setSearchQuery("");
                  setStateFilter("all");
                }}
              >
                {tx("Effacer les filtres", "Clear filters")}
              </button>
            </div>
          )}

          {!loading && !loadError && enrichedShares.length > 0 && (
            <ul className="sharing-doc-list">
              {enrichedShares.map(({ share, linkState, sourceState, base, title }) => {
                const isActive = linkState === "active";
                const isExpired = linkState === "expired";
                const isCopied = copiedId === share.id;
                const urlVisible = revealedUrlIds.has(share.id);
                const menuOpen = openMenuId === share.id;
                const modeLabel = documentModeLabel(share.settings?.documentMode ?? "cv", locale);
                const counts = analyticsCounts[share.id];
                const isRenaming = renamingShare?.id === share.id;

                return (
                  <li key={share.id} className={`sharing-doc-row is-${linkState}`}>
                    <div className="sharing-doc-main">
                      <div className="sharing-doc-top">
                        {isRenaming ? (
                          <form
                            className="sharing-rename-inline"
                            onSubmit={(e) => {
                              e.preventDefault();
                              void submitRename();
                            }}
                          >
                            <input
                              aria-label={tx("Nom du lien", "Link name")}
                              maxLength={120}
                              value={renamingShare.value}
                              autoFocus
                              onChange={(e) => setRenamingShare({ ...renamingShare, value: e.target.value })}
                            />
                            <button type="submit" className="button button-primary small-button" disabled={busy || !renamingShare.value.trim()}>
                              {tx("Enregistrer", "Save")}
                            </button>
                            <button type="button" className="button button-outline small-button" onClick={() => setRenamingShare(null)}>
                              {tx("Annuler", "Cancel")}
                            </button>
                          </form>
                        ) : (
                          <strong className="sharing-doc-title">{title}</strong>
                        )}

                        <span className={`sharing-status-pill is-${linkState}`}>
                          {isActive ? (
                            <Check size={13} aria-hidden="true" />
                          ) : isExpired ? (
                            <Clock size={13} aria-hidden="true" />
                          ) : (
                            <ShieldOff size={13} aria-hidden="true" />
                          )}
                          {isActive
                            ? tx("Actif", "Active")
                            : isExpired
                              ? tx("Expiré", "Expired")
                              : tx("Désactivé", "Disabled")}
                        </span>
                      </div>

                      <div className="sharing-doc-meta">
                        <span>{modeLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {tx("Publié le ", "Published ")}{shortDate(share.published_at || share.updated_at)}
                        </span>
                        {share.expires_at && Number.isFinite(Date.parse(share.expires_at)) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {isExpired ? tx("Expiré le ", "Expired ") : tx("Expire le ", "Expires ")}
                              {shortDate(share.expires_at)}
                            </span>
                          </>
                        )}
                        {share.has_passcode && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="sharing-lock-tag">
                              <KeyRound size={12} aria-hidden="true" /> {tx("Code requis", "Code required")}
                            </span>
                          </>
                        )}
                        {flags.showcaseAnalyticsEnabled && counts && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="sharing-views-tag">
                              {counts.views} {tx("vue(s)", "view(s)")}
                            </span>
                          </>
                        )}
                      </div>

                      {shouldShowMissingSourceReassurance(linkState, sourceState) && (
                        <p className="field-help sharing-source-note">
                          {tx(
                            "Dossier d’origine indisponible. La version publiée reste accessible.",
                            "Original dossier unavailable. The published version remains accessible.",
                          )}
                        </p>
                      )}

                      {isActive && sourceState === "unpublished_changes" && base?.state === "changed" && (
                        <div className="sharing-update-inline">
                          <span className="share-status is-changed">
                            {tx("Modifications non publiées dans le dossier", "Unpublished dossier changes")}
                          </span>
                          <button
                            type="button"
                            className="button button-outline small-button"
                            disabled={busy}
                            onClick={() => update(share, base)}
                          >
                            {tx("Mettre à jour la version", "Update version")}
                          </button>
                        </div>
                      )}

                      {urlVisible && (
                        <div className="sharing-url-reveal">
                          <input
                            readOnly
                            aria-label={tx("Adresse du lien partagé", "Shared link URL")}
                            value={urlOf(share)}
                            onFocus={(e) => e.target.select()}
                          />
                        </div>
                      )}
                    </div>

                    <div className="sharing-doc-actions">
                      {isActive && (
                        <>
                          <button
                            type="button"
                            className={"button small-button " + (isCopied ? "button-primary" : "button-outline")}
                            onClick={() => void copyShareLink(share)}
                          >
                            {isCopied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                            {isCopied ? tx("Copié", "Copied") : tx("Copier le lien", "Copy link")}
                          </button>
                          <button
                            type="button"
                            className="button button-outline small-button"
                            onClick={() => setHubState({ share, view: "hub" })}
                          >
                            <Share2 size={15} aria-hidden="true" />
                            {tx("Partager", "Share")}
                          </button>
                          <a
                            className="button button-outline small-button"
                            href={"/cv/" + share.token}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <ExternalLink size={15} aria-hidden="true" />
                            {tx("Voir la version publiée", "View published version")}
                          </a>
                        </>
                      )}

                      {linkState === "disabled" && (
                        <button
                          type="button"
                          className="button button-primary small-button"
                          disabled={busy}
                          onClick={() => void reactivate(share)}
                        >
                          {tx("Réactiver le lien", "Reactivate link")}
                        </button>
                      )}

                      {isExpired && (
                        <button
                          type="button"
                          className="button button-outline small-button"
                          disabled={busy}
                          onClick={() => setHubState({ share, view: "access" })}
                        >
                          <Shield size={15} aria-hidden="true" />
                          {tx("Gérer l’accès", "Manage access")}
                        </button>
                      )}

                      <div className="sharing-more-wrap">
                        <button
                          type="button"
                          className="button button-outline small-button sharing-more-trigger"
                          aria-expanded={menuOpen}
                          aria-haspopup="menu"
                          aria-label={tx("Plus d’actions pour ", "More actions for ") + title}
                          onClick={() => setOpenMenuId(menuOpen ? null : share.id)}
                        >
                          <MoreHorizontal size={16} aria-hidden="true" />
                        </button>
                        {menuOpen && (
                          <div className="sharing-more-menu" role="menu">
                            {isActive && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  toggleRevealUrl(share.id);
                                  setOpenMenuId(null);
                                }}
                              >
                                <Eye size={14} aria-hidden="true" />
                                {urlVisible ? tx("Masquer le lien", "Hide link") : tx("Afficher le lien", "Show link")}
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setRenamingShare({ id: share.id, value: share.label });
                                setOpenMenuId(null);
                              }}
                            >
                              <Pencil size={14} aria-hidden="true" />
                              {tx("Renommer", "Rename")}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setHubState({ share, view: "access" });
                                setOpenMenuId(null);
                              }}
                            >
                              <Shield size={14} aria-hidden="true" />
                              {tx("Gérer l’accès", "Manage access")}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setHubState({ share, view: "analytics" });
                                setOpenMenuId(null);
                              }}
                            >
                              <BarChart3 size={14} aria-hidden="true" />
                              {tx("Statistiques", "Statistics")}
                            </button>
                            {isActive && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setTarget(share.id);
                                  setLabel(share.label);
                                  setNotice("");
                                  setOpenMenuId(null);
                                  setPanel("create");
                                }}
                              >
                                <RefreshCw size={14} aria-hidden="true" />
                                {tx("Remplacer la version", "Replace version")}
                              </button>
                            )}
                            {isActive && (
                              <>
                                <hr className="sharing-menu-sep" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="is-destructive"
                                  onClick={() => void deactivate(share)}
                                >
                                  <ShieldOff size={14} aria-hidden="true" />
                                  {tx("Désactiver le lien", "Disable link")}
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <span role="status" aria-live="polite" className="visually-hidden">
            {copiedId ? tx("Lien copié.", "Link copied.") : ""}
          </span>
        </>
      )}

      {panel === "create" && (
        <div className="sharing-create-flow">
          <div className="sharing-list-topbar">
            <h2>{target ? tx("Mettre à jour une version partagée", "Update a shared version") : tx("Créer un lien de partage", "Create a sharing link")}</h2>
            <button
              type="button"
              className="button button-outline small-button"
              disabled={busy}
              onClick={() => {
                setTarget("");
                setPanel("list");
              }}
            >
              {tx("Retour à la liste", "Back to list")}
            </button>
          </div>

          <aside className="share-source">
            <strong>{tx("1. Dossier source", "1. Source dossier")}</strong>
            <p>
              {applicationLabel(source) || tx("Documents sans offre", "Documents without an offer")}
              {source.company && <> · {source.company}</>}
            </p>
            <label className="form-field">
              <span>{tx("Choisir un dossier", "Choose a dossier")}</span>
              <select
                value={source.id}
                disabled={busy || sourceLoading}
                onChange={(event) => void chooseSource(event.target.value)}
              >
                {[source, ...applications.filter((item) => item.id !== source.id)].map((item) => (
                  <option key={item.id} value={item.id}>
                    {applicationLabel(item) || tx("Documents sans offre", "Documents without an offer")}
                  </option>
                ))}
              </select>
            </label>
            {sourceLoading && <p role="status">{tx("Chargement…", "Loading…")}</p>}
          </aside>

          <fieldset disabled={busy || sourceLoading} className="share-options">
            <legend>{tx("2. Contenu et confidentialité", "2. Content & privacy")}</legend>
            <label className="form-field">
              <span>{tx("Documents à partager", "Documents to share")}</span>
              <select
                value={documentMode}
                onChange={(event) => setDocumentMode(event.target.value as "cv" | "letter" | "both")}
              >
                <option value="cv">{tx("CV uniquement", "CV only")}</option>
                <option value="letter" disabled={!letter.trim()}>
                  {tx("Lettre de motivation uniquement", "Cover letter only")}
                </option>
                <option value="both" disabled={!letter.trim()}>
                  {tx("CV + lettre de motivation", "CV + cover letter")}
                </option>
              </select>
            </label>
            {!letter.trim() && (
              <p className="field-help">{tx("Préparez une lettre dans le studio pour la partager.", "Prepare a cover letter in the studio to share it.")}</p>
            )}
            {documentMode !== "letter" && (
              <label className="form-field">
                <span>{tx("Version du CV", "CV version")}</span>
                <select value={kind} onChange={(event) => setKind(event.target.value)}>
                  <option value="general">{tx("CV général", "General CV")}</option>
                  {tailored && <option value="tailored">{tx("CV adapté à l’offre", "Tailored CV")}</option>}
                </select>
              </label>
            )}
            <label className="form-field">
              <span>{tx("Nom privé du lien (non visible au visiteur)", "Private link label (not shown to visitors)")}</span>
              <input
                maxLength={120}
                value={label}
                placeholder={tx("Ex. Chargé de clientèle · Société A", "e.g. Account Manager · Company A")}
                onChange={(event) => setLabel(event.target.value)}
              />
            </label>

            <div className="share-preset-row" role="group" aria-label={tx("Préréglages de confidentialité", "Privacy presets")}>
              <button type="button" className="button button-outline small-button" onClick={() => setOptions(SHARE_PRESETS.minimal)}>
                {tx("Minimal (sans contact)", "Minimal (no contact)")}
              </button>
              <button type="button" className="button button-outline small-button" onClick={() => setOptions(SHARE_PRESETS.recruiter)}>
                {tx("Standard", "Standard")}
              </button>
              <button type="button" className="button button-outline small-button" onClick={() => setOptions(SHARE_PRESETS.complete)}>
                {tx("Complet", "Complete")}
              </button>
            </div>

            <fieldset className="share-checkboxes">
              <legend>{tx("Informations incluses", "Included information")}</legend>
              {SHARE_FIELDS.filter((field) => documentMode !== "letter" || ["email", "phone", "location"].includes(field)).map((field) => (
                <label key={field}>
                  <input
                    type="checkbox"
                    checked={options[field]}
                    onChange={(event) => setOptions({ ...options, [field]: event.target.checked })}
                  />{" "}
                  {t(labels[field])}
                </label>
              ))}
            </fieldset>
            <p className="field-help" role="status">
              {locale === "fr" ? "Champs qui seront publiés : " : "Fields that will be published: "}
              <strong>
                {SHARE_FIELDS.filter((field) => (documentMode !== "letter" || ["email", "phone", "location"].includes(field)) && options[field])
                  .map((field) => t(labels[field]))
                  .join(", ") || (locale === "fr" ? "Aucun champ optionnel" : "No optional fields")}
              </strong>
              {" · "}
              {options.location
                ? (locale === "fr" ? "Ville/localisation visible" : "City/location visible")
                : (locale === "fr" ? "Ville/localisation masquée" : "City/location hidden")}
            </p>
          </fieldset>

          {!target && (flags.shareExpiryEnabled || flags.sharePasscodeEnabled) && (
            <fieldset disabled={busy || sourceLoading} className="share-options">
              <legend>{tx("3. Accès (facultatif)", "3. Access (optional)")}</legend>
              {flags.shareExpiryEnabled && (
                <div className="share-access-group">
                  <span className="field-help">{tx("Durée de validité du lien :", "Link validity:")}</span>
                  <div className="share-preset-row">
                    {([
                      ["none", tx("Sans expiration", "No expiry")],
                      ["7", tx("7 jours", "7 days")],
                      ["30", tx("30 jours", "30 days")],
                      ["90", tx("90 jours", "90 days")],
                      ["custom", tx("Date précise", "Custom date")],
                    ] as const).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        className={"button small-button " + (expiryPreset === val ? "button-primary" : "button-outline")}
                        aria-pressed={expiryPreset === val}
                        onClick={() => setExpiryPreset(val)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  {expiryPreset === "custom" && (
                    <label className="form-field">
                      <span>{tx(`Date et heure (${tzLabel})`, `Date and time (${tzLabel})`)}</span>
                      <input type="datetime-local" value={customExpiry} onChange={(e) => setCustomExpiry(e.target.value)} />
                    </label>
                  )}
                </div>
              )}

              {flags.sharePasscodeEnabled && (
                <label className="form-field">
                  <span>{tx("Code d’accès facultatif (pour documents sensibles)", "Optional access code (for sensitive documents)")}</span>
                  <input
                    type="text"
                    autoComplete="off"
                    maxLength={64}
                    value={createPasscode}
                    placeholder={tx("Laisser vide pour accès libre par lien", "Leave empty for open link access")}
                    onChange={(e) => setCreatePasscode(e.target.value)}
                  />
                  <small className="field-help">
                    {tx(
                      "Transmettez ce code par un canal séparé. Il n’est jamais inclus dans l’URL ni dans le code QR.",
                      "Send this code via a separate channel. It is never included in the URL or QR code.",
                    )}
                  </small>
                </label>
              )}
            </fieldset>
          )}

          {freeTextContacts.length > 0 && (
            <p className="inline-error" role="alert">
              {t("Hidden contact details appear inside your free text (summary, experience, or letter): ") +
                freeTextContacts.map((item) => t(item === "email" ? "Email" : "Phone")).join(", ") +
                "."}
            </p>
          )}
          {language !== locale && (
            <p className="field-help">
              {t("Document language: ")}
              <span lang={language}>{DOCUMENT_LANGUAGE_NAMES[language]}</span>
            </p>
          )}
          {documentMode !== "letter" && kind === "tailored" && source.id === sourceApplication.id && outdated && (
            <p className="inline-error">{t("This tailored CV is outdated. Review it before sharing.")}</p>
          )}
          {documentMode !== "cv" && source.id === sourceApplication.id && letterOutdated && (
            <p className="inline-error">{t("This letter is outdated. Review it before sharing.")}</p>
          )}
          {((documentMode !== "letter" && kind === "tailored" && tailored?.confirmations?.length) ||
            (documentMode !== "cv" &&
              ((source.letterConfirmations?.length ?? 0) > 0 || confirmationMarkers(letter).length > 0))) ? (
            <AiConfirmationNotice
              points={Array.from(
                new Set([
                  ...(documentMode !== "letter" && kind === "tailored" ? tailored?.confirmations ?? [] : []),
                  ...(documentMode !== "cv" ? [...(source.letterConfirmations ?? []), ...confirmationMarkers(letter)] : []),
                ]),
              )}
            />
          ) : null}

          {snapshot && (
            <details className="share-preview-disclosure">
              <summary>{tx("Vérifier l’aperçu exact avant création", "Review exact preview before creating")}</summary>
              <div className="share-preview">
                <SharedDocuments snapshot={snapshot} />
              </div>
            </details>
          )}

          {target && (
            <p className="share-hub-notice is-warning">
              {tx(
                "Cette mise à jour remplacera la version affichée pour toute personne disposant déjà de ce lien.",
                "This update will replace the version shown to everyone who already has this link.",
              )}
            </p>
          )}

          <div className="sharing-create-actions">
            <button
              type="button"
              className="button button-primary"
              disabled={busy || sourceLoading || !snapshot}
              onClick={() => publish()}
            >
              {busy
                ? tx("Enregistrement…", "Saving…")
                : target
                  ? tx("Mettre à jour la version", "Update version")
                  : tx("Créer le lien", "Create link")}
            </button>
            <button
              type="button"
              className="button button-outline"
              disabled={busy}
              onClick={() => {
                setTarget("");
                setPanel("list");
              }}
            >
              {tx("Annuler", "Cancel")}
            </button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="inline-error">{t(error)}</p>}
      {notice && <p role="status" aria-atomic="true" className="field-help">{notice}</p>}
    </div>
  );

  const reviewDialog = (
    <Dialog open={review !== null} onOpenChange={(open) => { if (!open && !busy) setReview(null); }}>
      <DialogContent className="cv-sharing-dialog document-review-dialog" closeLabel={tx("Fermer", "Close")} showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{tx("Vérifier avant de créer le lien", "Review before creating the link")}</DialogTitle>
          <DialogDescription>
            {review?.isUpdate
              ? tx(
                  "Toute personne disposant déjà de ce lien verra immédiatement cette nouvelle version.",
                  "Everyone who already has this link will immediately see this new version.",
                )
              : tx(
                  "Vérifiez exactement ce que le destinataire verra, y compris les coordonnées.",
                  "Check exactly what the recipient will see, including contact details.",
                )}
          </DialogDescription>
        </DialogHeader>
        {review && (
          <>
            <strong>{review.input.label}</strong>
            <DocumentChecklist warnings={review.warnings} />
            <div className="share-preview">
              <SharedDocuments snapshot={review.input.snapshot} />
            </div>
            {error && <p role="alert" className="inline-error">{t(error)}</p>}
            <div className="form-actions">
              <button type="button" className="button button-outline" disabled={busy} onClick={() => setReview(null)}>
                {tx("Revenir aux réglages", "Back to settings")}
              </button>
              <button type="button" className="button button-primary" disabled={busy} onClick={() => void confirmPublication()}>
                {busy
                  ? tx("Enregistrement…", "Saving…")
                  : review.isUpdate
                    ? tx("Confirmer la mise à jour", "Confirm update")
                    : tx("Créer le lien", "Create link")}
              </button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );

  const shareHub = (
    <ShareHubDialog
      key={hubState ? `${hubState.share.id}-${hubState.view}` : "closed"}
      open={hubState !== null}
      initialView={hubState?.view ?? "hub"}
      target={hubState ? buildHubTarget(hubState.share) : null}
      flags={flags}
      onClose={() => setHubState(null)}
    />
  );

  if (presentation === "page") {
    return (
      <section className="panel sharing-page">
        {content}
        {confirmation}
        {reviewDialog}
        {shareHub}
      </section>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={async (open) => {
        if (
          !open &&
          !busy &&
          (!dirty ||
            (await confirm({
              title: t("Discard sharing draft"),
              description: t("Discard this sharing draft? Nothing has been published."),
              subject: label,
              action: t("Discard"),
              destructive: true,
            })))
        ) {
          onClose();
        }
      }}
    >
      <DialogContent className="cv-sharing-dialog" closeLabel={tx("Fermer", "Close")}>
        {content}
        {confirmation}
        {reviewDialog}
        {shareHub}
      </DialogContent>
    </Dialog>
  );
}
