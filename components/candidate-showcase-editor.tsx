"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Check,
  Download,
  ExternalLink,
  Eye,
  Link2,
  Monitor,
  MoreHorizontal,
  Palette,
  RefreshCw,
  Settings,
  Share2,
  ShieldOff,
  Smartphone,
  Undo2,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useConfirmAction } from "@/components/confirm-action";
import { usePreferences } from "@/components/preferences";
import { DirectoryPreview } from "@/components/member-directory";
import { DirectorySections } from "@/components/directory-sections";
import { DrivingLicenceControl } from "@/components/driving-licence-control";
import { CompensationEditor } from "@/components/publication-compensation";
import { ProfileContactDialog } from "@/components/profile-share-panel";
import { ShareHubDialog } from "@/components/share-hub-dialog";
import { PrivateAnalyticsPanel } from "@/components/private-analytics-panel";
import { ShowcaseAppearancePanel } from "@/components/showcase-appearance-panel";
import { ShowcaseAliasPanel } from "@/components/showcase-alias-panel";
import {
  directoryBody,
  directoryText,
  emptyDirectoryBody,
  type DirectoryBody,
  type DirectoryEntry,
} from "@/lib/directory";
import { prepareShowcaseDraft, visibleDraftSections, type DraftSection } from "@/lib/showcase-draft";
import {
  DEFAULT_SHOWCASE_APPEARANCE,
  resolveShowcaseState,
  showcasePrimaryAction,
  type ShowcaseLinkState,
} from "@/lib/sharing/status-model";
import { DEFAULT_CLIENT_SHARING_FLAGS, type SharingFeatureFlags } from "@/lib/sharing/feature-flags";
import { showcaseHasWorkExamples } from "@/lib/sharing/linkedin";
import type { CareerData } from "@/lib/career/types";

async function readJson(url: string, signal?: AbortSignal) {
  const r = await fetch(url, { signal, cache: "no-store" });
  if (!r.ok) throw Error("unavailable");
  return r.json();
}

function visibleFieldSummary(body: DirectoryBody, fr: boolean): string[] {
  const fields: string[] = [];
  if (body.displayName.trim()) fields.push(fr ? "Nom affiché" : "Display name");
  if (body.title.trim()) fields.push(fr ? "Titre professionnel" : "Professional title");
  if (body.location.trim()) fields.push(fr ? "Localisation" : "Location");
  if (body.summary.trim()) fields.push(fr ? "Présentation" : "Introduction");
  if (body.drivingLicense?.trim()) fields.push(fr ? "Permis de conduire" : "Driving licence");
  if (body.compensation) fields.push(fr ? "Prétentions salariales" : "Salary expectations");
  for (const s of body.sections) {
    if (s.heading.trim() && (s.text.trim() || (s.items && s.items.length > 0))) {
      fields.push(s.heading);
    }
  }
  if (body.contactEmail.trim()) fields.push(fr ? "E-mail public" : "Public email");
  if (body.contactPhone?.trim()) fields.push(fr ? "Téléphone public" : "Public phone");
  if (body.linkedin?.trim()) fields.push("LinkedIn");
  if (body.website.trim()) fields.push(fr ? "Site web" : "Website");
  return fields;
}

function expandedPublicFields(prev: DirectoryBody | null, next: DirectoryBody): boolean {
  if (!prev) return true;
  if (!prev.contactEmail && next.contactEmail) return true;
  if (!prev.contactPhone && next.contactPhone) return true;
  if (!prev.linkedin && next.linkedin) return true;
  if (!prev.website && next.website) return true;
  if (!prev.location && next.location) return true;
  if (!prev.drivingLicense && next.drivingLicense) return true;
  if (!prev.compensation && next.compensation) return true;
  return next.sections.length > prev.sections.length;
}

function formatSavedTime(date: Date, fr: boolean): string {
  if (fr) {
    const hh = String(date.getHours()).padStart(2, "0");
    const mm = String(date.getMinutes()).padStart(2, "0");
    return `Brouillon privé enregistré à ${hh} h ${mm}`;
  }
  return `Private draft saved at ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

export function CandidateShowcaseEditor({ data }: { data?: CareerData }) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [flags, setFlags] = useState<SharingFeatureFlags>(DEFAULT_CLIENT_SHARING_FLAGS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [row, setRow] = useState<DirectoryEntry | null>(null);
  const [editing, setEditing] = useState<{ id: string; revision: number; body: DirectoryBody } | null>(null);
  const [draftSections, setDraftSections] = useState<DraftSection[] | undefined>(undefined);
  const [draftRevision, setDraftRevision] = useState(0);
  const [builderKey, setBuilderKey] = useState(0);
  const [activeSectionIndex, setActiveSectionIndex] = useState<number | null>(null);

  // Autosave status
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error" | "conflict">("idle");
  const [savedLabel, setSavedLabel] = useState("");
  const [restoredBanner, setRestoredBanner] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [serverDraftBody, setServerDraftBody] = useState<DirectoryBody | null>(null);

  // Rebuild undo
  const [rebuildUndo, setRebuildUndo] = useState<{
    body: DirectoryBody;
    sections: DraftSection[] | undefined;
    summary: string;
  } | null>(null);

  // Panels & modals (never modal-on-modal)
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [mobileTab, setMobileTab] = useState<"edit" | "preview">("edit");
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [shareHubOpen, setShareHubOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [aliasOpen, setAliasOpen] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [publishConsent, setPublishConsent] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [shortAlias, setShortAlias] = useState<string | null>(null);

  const saveSeqRef = useRef(0);
  const autosaveTimerRef = useRef<number | null>(null);
  const editScrollRef = useRef(0);
  const previewScrollRef = useRef(0);

  // Load feature flags & current alias
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/sharing/config", { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.flags) setFlags(d.flags);
      })
      .catch(() => {});
    void fetch("/api/showcase-alias", { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.currentAlias) setShortAlias(d.currentAlias);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Load showcase row + private draft
  async function loadAll(showSpinner = true) {
    if (showSpinner) {
      setLoading(true);
      setLoadError("");
    }
    try {
      const [dirData, draftData] = await Promise.all([
        readJson("/api/directory?own=true"),
        readJson("/api/showcase-draft"),
      ]);
      const existing: DirectoryEntry | null =
        (dirData.items as DirectoryEntry[]).find((item) => item.kind === "profile") ?? null;
      setRow(existing);
      const savedDraft = draftData?.draft as
        | { body: DirectoryBody; sections: DraftSection[]; revision: number; updated_at?: string }
        | null
        | undefined;
      if (savedDraft) {
        setDraftRevision(savedDraft.revision);
        setDraftSections(savedDraft.sections);
        setEditing({
          id: existing?.id ?? crypto.randomUUID(),
          revision: existing?.revision ?? 0,
          body: { ...savedDraft.body, sections: visibleDraftSections(savedDraft.sections) },
        });
        setRestoredBanner(true);
        if (savedDraft.updated_at && Number.isFinite(Date.parse(savedDraft.updated_at))) {
          setSavedLabel(formatSavedTime(new Date(savedDraft.updated_at), fr));
        }
      } else if (existing) {
        setDraftRevision(0);
        setDraftSections(undefined);
        setEditing({ id: existing.id, revision: existing.revision, body: existing.body });
      } else {
        const prepared = data ? prepareShowcaseDraft(data) : undefined;
        setDraftRevision(0);
        setDraftSections(prepared?.sections);
        setEditing({
          id: crypto.randomUUID(),
          revision: 0,
          body: prepared?.body ?? { ...emptyDirectoryBody, sections: [] },
        });
      }
      setBuilderKey((v) => v + 1);
      setDirty(false);
      setSaveState("idle");
    } catch {
      setLoadError(
        t(
          "Chargement indisponible. Votre préparation est conservée. Réessayez.",
          "Loading unavailable. Your draft is kept. Please retry.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAll(false);
    });
    return () => {
      active = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard overlap detection for mobile sticky action bar
  useEffect(() => {
    if (typeof window === "undefined") return;
    const vv = window.visualViewport;
    if (!vv) return;
    const baseline = window.innerHeight;
    function onResize() {
      if (!vv) return;
      const ratio = vv.height / baseline;
      setKeyboardOpen(ratio < 0.78);
    }
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, []);

  // Warn on navigation if unsaved or publishing
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty || publishBusy) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, publishBusy]);

  // Visible sanitized draft body (same projection used in preview and publish)
  const visibleBody = useMemo<DirectoryBody | null>(() => {
    if (!editing) return null;
    const sections = editing.body.sections.filter((s) => s.text.trim() || (s.items && s.items.length > 0));
    return {
      ...editing.body,
      attachment: null,
      sections,
    };
  }, [editing]);

  const hasUnpublishedChanges = useMemo(() => {
    if (!row || !visibleBody) return false;
    return JSON.stringify(visibleBody) !== JSON.stringify(row.body);
  }, [row, visibleBody]);

  const showcaseState: ShowcaseLinkState = resolveShowcaseState({
    hasRow: Boolean(row),
    active: Boolean(row?.active),
    externalEnabled: Boolean(row?.external_enabled),
    hasUnpublishedChanges,
  });

  const primaryAction = showcasePrimaryAction(showcaseState);

  // Strict private draft autosave (~1s debounce, revision-guarded, NEVER publishes)
  async function persistPrivateDraft(currentEditing = editing, currentSections = draftSections): Promise<boolean> {
    if (!currentEditing) return false;
    const seq = ++saveSeqRef.current;
    setSaveState("saving");
    try {
      const sections: DraftSection[] =
        currentSections ??
        currentEditing.body.sections.map((s) => ({
          ...s,
          visible: true,
          items: s.items?.map((i) => ({ ...i, visible: true })),
        }));
      const r = await fetch("/api/showcase-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          revision: draftRevision,
          body: currentEditing.body,
          sections,
        }),
      });
      if (seq !== saveSeqRef.current) return false;
      if (r.status === 409) {
        setSaveState("conflict");
        // Fetch server draft for comparison without overwriting local input.
        void readJson("/api/showcase-draft")
          .then((d) => {
            if (d?.draft?.body) setServerDraftBody(d.draft.body);
          })
          .catch(() => {});
        return false;
      }
      if (!r.ok) {
        setSaveState("error");
        return false;
      }
      const saved = await r.json();
      if (seq !== saveSeqRef.current) return false;
      setDraftRevision(saved.revision);
      setDirty(false);
      setSaveState("saved");
      setSavedLabel(formatSavedTime(new Date(), fr));
      return true;
    } catch {
      if (seq === saveSeqRef.current) setSaveState("error");
      return false;
    }
  }

  function updateBody(nextBody: DirectoryBody, nextSections?: DraftSection[]) {
    if (!editing) return;
    const nextEditing = { ...editing, body: nextBody };
    setEditing(nextEditing);
    if (nextSections !== undefined) setDraftSections(nextSections);
    setDirty(true);
    setRestoredBanner(false);
    setPublishError("");
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => {
      void persistPrivateDraft(nextEditing, nextSections ?? draftSections);
    }, 1000);
  }

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, []);

  async function publishShowcase() {
    if (!editing || !visibleBody || publishBusy) return;
    if (!directoryBody.safeParse(visibleBody).success) {
      setPublishError(
        t(
          "Renseignez le titre professionnel (2 caractères min.), le nom affiché et des coordonnées valides.",
          "Complete the professional title (min 2 chars), display name, and valid contact details.",
        ),
      );
      return;
    }
    setPublishBusy(true);
    setPublishError("");
    try {
      // Save private draft first (never drops local edits on publish).
      if (dirty || saveState === "error") {
        const draftOk = await persistPrivateDraft(editing, draftSections);
        if (!draftOk) {
          setPublishError(
            t(
              "Enregistrez d’abord votre brouillon privé avant de publier.",
              "Save your private draft first before publishing.",
            ),
          );
          return;
        }
      }
      const r = await fetch("/api/directory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "publish",
          id: editing.id,
          revision: row?.revision ?? editing.revision,
          jobId: null,
          body: visibleBody,
          consent: true,
          externalConsent: true,
        }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        setPublishError(
          err.error?.code === "record_changed"
            ? t(
                "Votre vitrine a été modifiée dans un autre onglet. Actualisez avant de publier.",
                "Your showcase changed in another tab. Refresh before publishing.",
              )
            : t(
                "Publication non confirmée. Votre brouillon est conservé. Réessayez.",
                "Publication not confirmed. Your draft is kept. Please retry.",
              ),
        );
        return;
      }
      const dirData = await readJson("/api/directory?own=true");
      const fresh: DirectoryEntry | null =
        (dirData.items as DirectoryEntry[]).find((item) => item.kind === "profile") ?? null;
      if (fresh) {
        setRow(fresh);
        setEditing((prev) => (prev ? { ...prev, id: fresh.id, revision: fresh.revision } : prev));
      }
      setPublishModalOpen(false);
      setPublishConsent(false);
    } finally {
      setPublishBusy(false);
    }
  }

  async function takeOffline() {
    if (!row || publishBusy) return;
    const ok = await confirm({
      title: t("Mettre ma vitrine hors ligne", "Take my showcase offline"),
      description: t(
        "Les visiteurs ne pourront plus ouvrir votre vitrine ni son adresse courte. Votre brouillon et vos liens de documents partagés restent intacts.",
        "Visitors will no longer be able to open your showcase or its short URL. Your draft and shared document links remain intact.",
      ),
      action: t("Mettre hors ligne", "Take offline"),
      destructive: true,
    });
    if (!ok) return;
    setPublishBusy(true);
    setMoreOpen(false);
    try {
      const r = await fetch("/api/directory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "withdraw", id: row.id, revision: row.revision }),
      });
      if (r.ok) {
        const dirData = await readJson("/api/directory?own=true");
        const fresh: DirectoryEntry | null =
          (dirData.items as DirectoryEntry[]).find((item) => item.kind === "profile") ?? null;
        setRow(fresh);
        if (fresh) setEditing((prev) => (prev ? { ...prev, revision: fresh.revision } : prev));
      }
    } finally {
      setPublishBusy(false);
    }
  }

  async function handleRebuildFromProfile() {
    if (!data || !editing) return;
    setMoreOpen(false);
    const prepared = prepareShowcaseDraft(data);
    const prevExpCount = editing.body.sections.find((s) => s.heading === "Expériences")?.items?.length ?? 0;
    const nextExpCount = prepared.sections.find((s) => s.heading === "Expériences")?.items?.length ?? 0;
    const ok = await confirm({
      title: t("Repréparer depuis votre profil ?", "Rebuild from your profile?"),
      description: t(
        `Votre brouillon privé sera mis à jour depuis votre profil (${prevExpCount} → ${nextExpCount} expérience(s), ${prepared.sections.length} rubrique(s)). Rien ne sera publié automatiquement et vous pourrez annuler immédiatement.`,
        `Your private draft will be updated from your profile (${prevExpCount} → ${nextExpCount} experience(s), ${prepared.sections.length} section(s)). Nothing will be published automatically and you can undo immediately.`,
      ),
      action: t("Repréparer le brouillon", "Rebuild draft"),
    });
    if (!ok) return;

    setRebuildUndo({
      body: editing.body,
      sections: draftSections,
      summary: t(
        `Brouillon reconstruit (${prepared.sections.length} rubrique(s)). Non publié.`,
        `Draft rebuilt (${prepared.sections.length} section(s)). Not published.`,
      ),
    });
    const nextBody: DirectoryBody = {
      ...prepared.body,
      appearance: editing.body.appearance,
      neutralSocialPreview: editing.body.neutralSocialPreview,
    };
    setBuilderKey((v) => v + 1);
    updateBody(nextBody, prepared.sections);
  }

  function undoRebuild() {
    if (!rebuildUndo) return;
    const prev = rebuildUndo;
    setRebuildUndo(null);
    setBuilderKey((v) => v + 1);
    updateBody(prev.body, prev.sections);
  }

  function handlePrimaryClick() {
    if (primaryAction.id === "share") {
      setShareHubOpen(true);
      return;
    }
    if (!visibleBody) return;
    const needsSummaryModal =
      showcaseState === "private_draft" ||
      showcaseState === "offline" ||
      expandedPublicFields(row?.body ?? null, visibleBody);
    if (needsSummaryModal) {
      setPublishConsent(false);
      setPublishError("");
      setPublishModalOpen(true);
    } else {
      void publishShowcase();
    }
  }

  function switchMobileTab(next: "edit" | "preview") {
    if (next === mobileTab) return;
    if (mobileTab === "edit") editScrollRef.current = window.scrollY;
    else previewScrollRef.current = window.scrollY;
    setMobileTab(next);
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: next === "edit" ? editScrollRef.current : previewScrollRef.current, behavior: "instant" });
    });
  }

  async function recheckShowcaseState(): Promise<ShowcaseLinkState> {
    try {
      const dirData = await readJson("/api/directory?own=true");
      const fresh: DirectoryEntry | null =
        (dirData.items as DirectoryEntry[]).find((item) => item.kind === "profile") ?? null;
      setRow(fresh);
      return resolveShowcaseState({
        hasRow: Boolean(fresh),
        active: Boolean(fresh?.active),
        externalEnabled: Boolean(fresh?.external_enabled),
        hasUnpublishedChanges: Boolean(fresh && visibleBody && JSON.stringify(visibleBody) !== JSON.stringify(fresh.body)),
      });
    } catch {
      return showcaseState;
    }
  }

  if (loading) {
    return (
      <section className="panel showcase-workspace">
        <p role="status">{t("Chargement de votre vitrine…", "Loading your showcase…")}</p>
      </section>
    );
  }

  if (loadError || !editing || !visibleBody) {
    return (
      <section className="panel showcase-workspace">
        <p role="alert" className="inline-error">{loadError || t("Vitrine indisponible.", "Showcase unavailable.")}</p>
        <button type="button" className="button button-outline" onClick={() => void loadAll()}>
          <RefreshCw size={15} aria-hidden="true" />
          {t("Réessayer", "Retry")}
        </button>
      </section>
    );
  }

  const liveUrl =
    row?.share_token && (showcaseState === "live" || showcaseState === "live_unpublished_changes")
      ? shortAlias && flags.showcaseShortUrlEnabled
        ? `/v/${shortAlias}`
        : `/p/${row.share_token}`
      : null;

  const statusBadgeText =
    showcaseState === "private_draft"
      ? t("Brouillon privé", "Private draft")
      : showcaseState === "live"
        ? t("En ligne", "Live")
        : showcaseState === "live_unpublished_changes"
          ? t("En ligne · Modifications non publiées", "Live · Unpublished changes")
          : t("Hors ligne", "Offline");

  return (
    <section className="showcase-workspace">
      {confirmation}

      {/* Compact single-row header so live preview starts above the fold at 1366×768 */}
      <header className="showcase-compact-bar">
        <div className="showcase-compact-left">
          <span className={`sharing-status-pill is-${showcaseState === "live" ? "active" : showcaseState === "live_unpublished_changes" ? "changed" : "disabled"}`}>
            {statusBadgeText}
          </span>
          <span className="showcase-save-indicator" role="status" aria-live="polite">
            {saveState === "saving"
              ? t("Enregistrement du brouillon…", "Saving draft…")
              : saveState === "error"
                ? t("Brouillon non enregistré", "Draft not saved")
                : saveState === "conflict"
                  ? t("Conflit de version détecté", "Version conflict detected")
                  : savedLabel || (dirty ? t("Modifications locales", "Local changes") : "")}
          </span>
          {saveState === "error" && (
            <button type="button" className="button button-outline small-button" onClick={() => void persistPrivateDraft()}>
              {t("Réessayer", "Retry")}
            </button>
          )}
          {saveState === "conflict" && (
            <button type="button" className="button button-outline small-button" onClick={() => setConflictOpen(true)}>
              {t("Comparer les versions", "Compare versions")}
            </button>
          )}
        </div>

        <div className="showcase-compact-actions">
          {liveUrl && (
            <a className="button button-outline small-button" href={liveUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={15} aria-hidden="true" />
              {t("Voir la version en ligne", "View live version")}
            </a>
          )}
          {showcaseState === "live_unpublished_changes" && (
            <button type="button" className="button button-outline small-button" onClick={() => setShareHubOpen(true)}>
              <Share2 size={15} aria-hidden="true" />
              {t("Partager", "Share")}
            </button>
          )}
          <button
            type="button"
            className="button button-primary"
            disabled={publishBusy}
            onClick={handlePrimaryClick}
          >
            {primaryAction.id === "share" && <Share2 size={16} aria-hidden="true" />}
            {fr ? primaryAction.labelFr : primaryAction.labelEn}
          </button>

          <div className="sharing-more-wrap">
            <button
              type="button"
              className="button button-outline small-button sharing-more-trigger"
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              aria-label={t("Options de la vitrine", "Showcase options")}
              onClick={() => setMoreOpen((v) => !v)}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
            {moreOpen && (
              <div className="sharing-more-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    void persistPrivateDraft();
                  }}
                >
                  <Check size={14} aria-hidden="true" />
                  {t("Enregistrer le brouillon privé", "Save private draft")}
                </button>
                {row && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      setContactOpen(true);
                    }}
                  >
                    <Settings size={14} aria-hidden="true" />
                    {t("Contact et réservations", "Contact & booking")}
                  </button>
                )}
                {flags.showcaseThemesEnabled && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      setAppearanceOpen(true);
                    }}
                  >
                    <Palette size={14} aria-hidden="true" />
                    {t("Apparence", "Appearance")}
                  </button>
                )}
                {flags.showcaseShortUrlEnabled && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      setAliasOpen(true);
                    }}
                  >
                    <Link2 size={14} aria-hidden="true" />
                    {t("Adresse courte (/v/…)", "Short URL (/v/…)")}
                  </button>
                )}
                {data && (
                  <button type="button" role="menuitem" onClick={() => void handleRebuildFromProfile()}>
                    <RefreshCw size={14} aria-hidden="true" />
                    {t("Repréparer depuis mon profil", "Rebuild from my profile")}
                  </button>
                )}
                <a
                  role="menuitem"
                  download="vitrine-brouillon.txt"
                  href={"data:text/plain;charset=utf-8," + encodeURIComponent(directoryText(editing.body))}
                  onClick={() => setMoreOpen(false)}
                >
                  <Download size={14} aria-hidden="true" />
                  {t("Télécharger le texte", "Download text")}
                </a>
                {row && (showcaseState === "live" || showcaseState === "live_unpublished_changes") && (
                  <>
                    <hr className="sharing-menu-sep" />
                    <button type="button" role="menuitem" className="is-destructive" onClick={() => void takeOffline()}>
                      <ShieldOff size={14} aria-hidden="true" />
                      {t("Mettre hors ligne", "Take offline")}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {restoredBanner && (
        <div className="showcase-inline-banner" role="status">
          <span>{t("Brouillon privé restauré depuis votre compte.", "Private draft restored from your account.")}</span>
          <button type="button" className="button button-quiet small-button" onClick={() => setRestoredBanner(false)}>
            {t("Fermer", "Dismiss")}
          </button>
        </div>
      )}

      {rebuildUndo && (
        <div className="showcase-inline-banner" role="status">
          <span>{rebuildUndo.summary}</span>
          <button type="button" className="button button-outline small-button" onClick={undoRebuild}>
            <Undo2 size={14} aria-hidden="true" />
            {t("Annuler la reconstruction", "Undo rebuild")}
          </button>
        </div>
      )}

      {publishError && <p role="alert" className="inline-error">{publishError}</p>}

      {/* Mobile mode switcher (< 1024px) */}
      <div className="showcase-mobile-tabs" role="tablist" aria-label={t("Mode d’affichage", "View mode")}>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "edit"}
          className={"showcase-mobile-tab" + (mobileTab === "edit" ? " active" : "")}
          onClick={() => switchMobileTab("edit")}
        >
          {t("Modifier", "Edit")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "preview"}
          className={"showcase-mobile-tab" + (mobileTab === "preview" ? " active" : "")}
          onClick={() => switchMobileTab("preview")}
        >
          <Eye size={15} aria-hidden="true" />
          {t("Aperçu", "Preview")}
        </button>
      </div>

      {/* Desktop 40% / 60% split layout */}
      <div className={`showcase-split-grid mobile-tab-${mobileTab}`}>
        <div className="showcase-editor-col panel">
          <fieldset disabled={publishBusy} className="showcase-editor-fieldset">
            <section className="showcase-form-group">
              <h2>{t("Présentation", "Introduction")}</h2>
              <label className="form-field">
                <span>{t("Titre professionnel / poste visé *", "Professional title / target role *")}</span>
                <input
                  maxLength={200}
                  value={editing.body.title}
                  onChange={(e) => updateBody({ ...editing.body, title: e.target.value })}
                />
              </label>
              <label className="form-field">
                <span>{t("Nom affiché (nom ou pseudonyme) *", "Display name (name or alias) *")}</span>
                <input
                  maxLength={200}
                  value={editing.body.displayName}
                  onChange={(e) => updateBody({ ...editing.body, displayName: e.target.value })}
                />
              </label>
              <label className="form-field">
                <span>{t("Ville ou région (facultatif)", "City or region (optional)")}</span>
                <input
                  maxLength={200}
                  value={editing.body.location}
                  onChange={(e) => updateBody({ ...editing.body, location: e.target.value })}
                />
              </label>
              <label className="form-field">
                <span>{t("Présentation (facultatif)", "Introduction (optional)")}</span>
                <textarea
                  rows={4}
                  maxLength={4000}
                  value={editing.body.summary}
                  onChange={(e) => updateBody({ ...editing.body, summary: e.target.value })}
                />
              </label>
              <DrivingLicenceControl
                showcase
                value={editing.body.drivingLicense ?? ""}
                onChange={(value) => updateBody({ ...editing.body, drivingLicense: value })}
              />
              <CompensationEditor
                value={editing.body.compensation ?? null}
                recruiter={false}
                onChange={(compensation) => updateBody({ ...editing.body, compensation })}
              />
            </section>

            <section className="showcase-form-group">
              <DirectorySections
                key={builderKey}
                sections={editing.body.sections}
                initialDraft={draftSections}
                onDraftChange={(nextDraft) => {
                  setDraftSections(nextDraft);
                  updateBody({ ...editing.body, sections: visibleDraftSections(nextDraft) }, nextDraft);
                }}
                onChange={(sections) => updateBody({ ...editing.body, sections })}
                activeSectionIndex={activeSectionIndex}
                onActiveSectionChange={setActiveSectionIndex}
              />
            </section>

            <details className="showcase-contact-disclosure">
              <summary>{t("Coordonnées publiques (facultatives)", "Public contact details (optional)")}</summary>
              <p className="field-help">
                {t(
                  "Laissez un champ vide pour le masquer. Modifier votre profil principal n’ajoute jamais automatiquement de coordonnées ici.",
                  "Leave a field empty to hide it. Editing your main profile never automatically adds contact details here.",
                )}
              </p>
              <label className="form-field">
                <span>{t("E-mail public", "Public email")}</span>
                <input
                  type="email"
                  maxLength={200}
                  value={editing.body.contactEmail}
                  onChange={(e) => updateBody({ ...editing.body, contactEmail: e.target.value })}
                />
              </label>
              <label className="form-field">
                <span>{t("Téléphone public", "Public phone")}</span>
                <input
                  type="tel"
                  maxLength={40}
                  placeholder="+33 6 12 34 56 78"
                  value={editing.body.contactPhone ?? ""}
                  onChange={(e) => updateBody({ ...editing.body, contactPhone: e.target.value })}
                />
              </label>
              <label className="form-field">
                <span>{t("Profil LinkedIn public", "Public LinkedIn profile")}</span>
                <input
                  type="url"
                  maxLength={500}
                  placeholder="https://www.linkedin.com/in/..."
                  value={editing.body.linkedin ?? ""}
                  onChange={(e) => updateBody({ ...editing.body, linkedin: e.target.value })}
                />
              </label>
              <label className="form-field">
                <span>{t("Site web public", "Public website")}</span>
                <input
                  type="url"
                  maxLength={500}
                  placeholder="https://..."
                  value={editing.body.website}
                  onChange={(e) => updateBody({ ...editing.body, website: e.target.value })}
                />
              </label>
            </details>
          </fieldset>
        </div>

        {/* Right 60% Live Draft Preview using the shared visitor component */}
        <aside className="showcase-preview-col" aria-label={t("Aperçu du brouillon", "Draft preview")}>
          <div className="showcase-preview-bar">
            <div className="showcase-preview-title">
              <strong>{t("Aperçu du brouillon", "Draft preview")}</strong>
              {liveUrl && (
                <a href={liveUrl} target="_blank" rel="noopener noreferrer" className="showcase-live-link">
                  <ExternalLink size={13} aria-hidden="true" />
                  {t("Voir la version en ligne", "View live version")}
                </a>
              )}
            </div>
            <div className="showcase-device-toggle" role="group" aria-label={t("Format d’aperçu", "Preview viewport")}>
              <button
                type="button"
                className={"button small-button " + (previewDevice === "desktop" ? "button-primary" : "button-outline")}
                aria-pressed={previewDevice === "desktop"}
                onClick={() => setPreviewDevice("desktop")}
              >
                <Monitor size={14} aria-hidden="true" />
                {t("Ordinateur", "Desktop")}
              </button>
              <button
                type="button"
                className={"button small-button " + (previewDevice === "mobile" ? "button-primary" : "button-outline")}
                aria-pressed={previewDevice === "mobile"}
                onClick={() => setPreviewDevice("mobile")}
              >
                <Smartphone size={14} aria-hidden="true" />
                {t("Mobile", "Mobile")}
              </button>
            </div>
          </div>

          <div className={`showcase-preview-stage is-${previewDevice}`}>
            <DirectoryPreview
              body={visibleBody}
              kind="profile"
              editableExport={false}
              compact={previewDevice === "mobile"}
              onConfigureContact={row ? () => setContactOpen(true) : undefined}
            />
          </div>

          {/* Contextual inline analytics summary bar */}
          {row && (
            <div className="showcase-analytics-strip panel">
              <button
                type="button"
                className="showcase-analytics-toggle"
                aria-expanded={analyticsOpen}
                onClick={() => setAnalyticsOpen((v) => !v)}
              >
                <span>
                  <BarChart3 size={16} aria-hidden="true" />{" "}
                  {t("Statistiques privées · 7 derniers jours", "Private statistics · Last 7 days")}
                </span>
                <span>{analyticsOpen ? t("Masquer", "Hide") : t("Afficher →", "Show →")}</span>
              </button>
              {analyticsOpen && <PrivateAnalyticsPanel kind="showcase" endpoint="/api/showcase-audience" compact />}
            </div>
          )}
        </aside>
      </div>

      {/* Mobile sticky action bar (auto-hides when virtual keyboard is open) */}
      {!keyboardOpen && (
        <div className="showcase-mobile-sticky-bar">
          <button
            type="button"
            className="button button-primary share-hub-full-btn"
            disabled={publishBusy}
            onClick={handlePrimaryClick}
          >
            {fr ? primaryAction.labelFr : primaryAction.labelEn}
          </button>
        </div>
      )}

      {/* Pre-publish confirmation modal */}
      <Dialog open={publishModalOpen} onOpenChange={(v) => { if (!publishBusy) setPublishModalOpen(v); }}>
        <DialogContent scrollable className="share-hub-dialog" closeLabel={t("Fermer", "Close")} showCloseButton={!publishBusy}>
          <DialogHeader>
            <DialogTitle>
              {showcaseState === "offline"
                ? t("Remettre ma vitrine en ligne", "Put my showcase back online")
                : t("Publier ma vitrine professionnelle", "Publish my professional showcase")}
            </DialogTitle>
            <DialogDescription>
              {showcaseState === "offline"
                ? t(
                    "Votre lien précédent redeviendra accessible à toute personne qui le détient.",
                    "Your previous link will become accessible again to anyone who has it.",
                  )
                : t(
                    "Vérifiez les rubriques visibles ci-dessous. Toute personne disposant du lien pourra consulter cette page sans compte.",
                    "Review the visible sections below. Anyone with the link will be able to view this page without an account.",
                  )}
            </DialogDescription>
          </DialogHeader>

          <div className="showcase-publish-summary">
            <strong>{t("Informations qui seront visibles :", "Information that will be visible:")}</strong>
            <ul>
              {visibleFieldSummary(visibleBody, fr).map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          <label className="share-checkbox-inline">
            <input
              type="checkbox"
              checked={publishConsent}
              disabled={publishBusy}
              onChange={(e) => setPublishConsent(e.target.checked)}
            />
            <span>
              {t(
                "J’ai vérifié ce contenu et j’accepte qu’il soit accessible sans compte via le lien de ma vitrine.",
                "I reviewed this content and agree to make it accessible without an account via my showcase link.",
              )}
            </span>
          </label>

          {publishError && <p role="alert" className="inline-error">{publishError}</p>}

          <DialogFooter>
            <button type="button" className="button button-outline" disabled={publishBusy} onClick={() => setPublishModalOpen(false)}>
              {t("Annuler", "Cancel")}
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={!publishConsent || publishBusy}
              onClick={() => void publishShowcase()}
            >
              {publishBusy ? t("Publication…", "Publishing…") : fr ? primaryAction.labelFr : primaryAction.labelEn}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Conflict comparison modal (HTTP 409) */}
      <Dialog open={conflictOpen} onOpenChange={setConflictOpen}>
        <DialogContent scrollable className="share-hub-dialog" closeLabel={t("Fermer", "Close")}>
          <DialogHeader>
            <DialogTitle>{t("Conflit de version du brouillon", "Draft version conflict")}</DialogTitle>
            <DialogDescription>
              {t(
                "Une version plus récente a été enregistrée depuis un autre onglet. Votre texte local est conservé.",
                "A newer version was saved from another tab. Your local text is preserved.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="showcase-conflict-grid">
            <div>
              <strong>{t("Votre version locale", "Your local version")}</strong>
              <p className="field-help">{editing.body.title} · {editing.body.displayName}</p>
              <p className="field-help">{editing.body.summary.slice(0, 180)}</p>
            </div>
            {serverDraftBody && (
              <div>
                <strong>{t("Version enregistrée sur le serveur", "Version saved on server")}</strong>
                <p className="field-help">{serverDraftBody.title} · {serverDraftBody.displayName}</p>
                <p className="field-help">{serverDraftBody.summary.slice(0, 180)}</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <button type="button" className="button button-outline" onClick={() => setConflictOpen(false)}>
              {t("Garder mon texte local", "Keep my local text")}
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setConflictOpen(false);
                void loadAll();
              }}
            >
              {t("Recharger la version serveur", "Reload server version")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Contact & booking settings dialog */}
      {contactOpen && row && (
        <ProfileContactDialog
          profile={row.id}
          onBusyChange={setPublishBusy}
          onClose={() => setContactOpen(false)}
        />
      )}

      {/* Appearance modal (P2 behind flag) */}
      <Dialog open={appearanceOpen} onOpenChange={setAppearanceOpen}>
        <DialogContent scrollable className="share-hub-dialog" closeLabel={t("Fermer", "Close")}>
          <DialogHeader>
            <DialogTitle>{t("Apparence de ma vitrine", "Showcase appearance")}</DialogTitle>
          </DialogHeader>
          <ShowcaseAppearancePanel
            value={editing.body.appearance ?? DEFAULT_SHOWCASE_APPEARANCE}
            onChange={(appearance) => updateBody({ ...editing.body, appearance })}
          />
          <DialogFooter>
            <button type="button" className="button button-primary" onClick={() => setAppearanceOpen(false)}>
              {t("Terminé", "Done")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Short URL alias modal (P2 behind flag) */}
      <Dialog open={aliasOpen} onOpenChange={setAliasOpen}>
        <DialogContent scrollable className="share-hub-dialog" closeLabel={t("Fermer", "Close")}>
          <DialogHeader>
            <DialogTitle>{t("Adresse courte de ma vitrine", "Showcase short URL")}</DialogTitle>
          </DialogHeader>
          <ShowcaseAliasPanel
            hasPublishedShowcase={Boolean(row)}
            onAliasChanged={(alias) => setShortAlias(alias)}
          />
          <DialogFooter>
            <button type="button" className="button button-outline" onClick={() => setAliasOpen(false)}>
              {t("Fermer", "Close")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unified Share Hub for Showcase */}
      <ShareHubDialog
        key={shareHubOpen ? `showcase-${row?.revision ?? 0}` : "showcase-closed"}
        open={shareHubOpen}
        target={
          row?.share_token
            ? {
                kind: "showcase",
                id: row.id,
                token: row.share_token,
                shortAlias,
                title: row.body.title || t("Ma vitrine professionnelle", "My professional showcase"),
                displayName: row.body.displayName,
                summary: row.body.summary,
                hasWorkExamples: showcaseHasWorkExamples(row.body.sections),
                neutralSocialPreview: Boolean(editing.body.neutralSocialPreview),
                state: showcaseState,
                publishedAt: row.updated_at,
                onRecheck: recheckShowcaseState,
                onGoToUpdate: () => {
                  setShareHubOpen(false);
                  void publishShowcase();
                },
                onOpenSettings: () => setContactOpen(true),
                onToggleNeutralPreview: (next) => updateBody({ ...editing.body, neutralSocialPreview: next }),
                onDisable: takeOffline,
              }
            : null
        }
        flags={flags}
        onClose={() => setShareHubOpen(false)}
      />
    </section>
  );
}
