"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from "./ui/dialog";
import { CalendarClock, Check, CheckCircle2, Coins, Copy, Download, HelpCircle, History, RefreshCw } from "lucide-react";
import Link from "next/link";
import { usePreferences } from "@/components/preferences";
import { actionLabel, effectiveActionPrice, formatPointCostBadge, formatVoiceMinutes, type Wallet, type PointAction } from "@/lib/points/catalog";
import { formatOperationResult } from "@/lib/points/result-format";
import { isValidActionPrice } from "@/lib/points/client";
import { StaleWalletResponseError, WalletUnauthorizedError, walletCache } from "@/lib/points/wallet-cache";
import { effectivePackPrice, effectivePackValidityDays, packDisplayName } from "@/lib/points/packs-shared";
import { PackCardBody, packCardClassName } from "@/components/pack-card-diff";
import {
  getCheckoutConsentCopy,
  shouldResetCheckoutConsents,
  TERMS_VERSION,
} from "@/lib/legal/terms-config";

/** Clears the in-memory wallet cache and aborts any in-flight request (called on sign-out or session invalidation). */
export function clearWalletCache() {
  walletCache.clear();
}

function fetchWallet() {
  return walletCache.fetchLatest();
}

const POINTS_SYNC_CHANNEL = "career-points-sync";
const POINTS_SYNC_STORAGE_KEY = "career-points-sync-ts";

function broadcastPointsUpdated() {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(POINTS_SYNC_CHANNEL);
      ch.postMessage("updated");
      ch.close();
    }
  } catch { /* ignore */ }
  try {
    localStorage.setItem(POINTS_SYNC_STORAGE_KEY, String(Date.now()));
  } catch { /* ignore */ }
}

function useWallet() {
  const [data, setData] = useState<Wallet | null>(() => walletCache.getCached());
  const [error, setError] = useState(false);
  const refresh = useCallback(async () => {
    const reqEpoch = walletCache.getEpoch();
    try {
      const value = await fetchWallet();
      if (walletCache.getEpoch() === reqEpoch) {
        setData(value);
        setError(false);
      }
    } catch (err) {
      if (err instanceof WalletUnauthorizedError) {
        setData(null);
        setError(true);
        return;
      }
      if (err instanceof StaleWalletResponseError || walletCache.getEpoch() !== reqEpoch) return;
      setData(null);
      setError(true);
    }
  }, []);
  useEffect(() => {
    let mounted = true;
    const unsubscribe = walletCache.subscribe((event) => {
      if (!mounted) return;
      if (event.kind === "updated") {
        setData(event.wallet);
        setError(false);
      } else if (event.kind === "unauthorized") {
        setData(null);
        setError(true);
      } else {
        setData(null);
        setError(false);
      }
    });
    const reqEpoch = walletCache.getEpoch();
    void fetchWallet().then(
      (value) => {
        if (mounted && walletCache.getEpoch() === reqEpoch) {
          setData(value);
          setError(false);
        }
      },
      (err) => {
        if (!mounted) return;
        if (err instanceof WalletUnauthorizedError) {
          setData(null);
          setError(true);
          return;
        }
        if (err instanceof StaleWalletResponseError || walletCache.getEpoch() !== reqEpoch) return;
        setData(null);
        setError(true);
      },
    );
    const onLocalUpdate = () => {
      void refresh();
      broadcastPointsUpdated();
    };
    const onFocus = () => void refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === POINTS_SYNC_STORAGE_KEY) void refresh();
    };
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(POINTS_SYNC_CHANNEL);
        channel.onmessage = () => void refresh();
      }
    } catch { channel = null; }
    window.addEventListener("points-updated", onLocalUpdate);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("storage", onStorage);
    return () => {
      mounted = false;
      unsubscribe();
      window.removeEventListener("points-updated", onLocalUpdate);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, [refresh]);
  return { data, error, refresh };
}

/**
 * Exposes session-scoped wallet pricing readiness and per-action price validation
 * so paid AI action buttons stay disabled until valid prices load AND pass the
 * exact displayed price into authorization.
 */
export function useWalletPricingReady(actions?: PointAction | PointAction[]) {
  const { data, error, refresh } = useWallet();
  const isActionReady = useCallback(
    (target?: PointAction | PointAction[]): boolean => {
      if (!data || error) return false;
      if (!target) return true;
      const list = Array.isArray(target) ? target : [target];
      return list.every((action) => isValidActionPrice(action, data));
    },
    [data, error],
  );
  const priceFor = useCallback(
    (action: PointAction): number | undefined => {
      if (!data || error) return undefined;
      if (!data.enabled) return 0;
      return isValidActionPrice(action, data) ? effectiveActionPrice(action, data) : undefined;
    },
    [data, error],
  );
  return {
    ready: isActionReady(actions),
    loading: !data && !error,
    error,
    refresh,
    userId: data?.userId,
    priceFor,
    isActionReady,
  };
}

export function PointCost({
  action,
  pending = false,
  durationSeconds,
  regenerationCount,
  hideWhenFree = false,
}: {
  action: PointAction | PointAction[];
  /** While an AI operation is in flight, freeze the cost pill without subtracting from live balance so mid-flight deductions never show a double-subtracted estimate. */
  pending?: boolean;
  /** Optional known audio duration (seconds) for per-minute transcription pricing. */
  durationSeconds?: number;
  /** Optional prior regeneration count for regenerate_experience (first 2 free, 3rd+ paid). */
  regenerationCount?: number;
  /** Hide the pill completely when the effective cost is 0 (e.g. first 2 free regenerations). */
  hideWhenFree?: boolean;
}) {
  const { data, error } = useWallet();
  const { locale } = usePreferences();
  if (error || !data) return <span className="point-cost point-cost-pending" role="status">{locale === "fr" ? error ? "Tarif indisponible" : "Chargement du tarif…" : error ? "Price unavailable" : "Loading price…"}</span>;
  if (!data.enabled) return <span className="point-cost">{locale === "fr" ? "Sans débit de points" : "No points charged"}</span>;
  const actions = Array.isArray(action) ? action : [action];
  const total = actions.reduce(
    (sum, item) => sum + effectiveActionPrice(item, data, { durationSeconds, regenerationCount }),
    0,
  );
  if (!Number.isSafeInteger(total) || total < 0) return <span className="point-cost">{locale === "fr" ? "Tarif indisponible" : "Price unavailable"}</span>;
  if (hideWhenFree && total === 0 && !pending) return null;
  if (pending) {
    return (
      <span
        className="point-cost point-cost-pending"
        title={locale === "fr" ? "Opération en cours" : "Operation in progress"}
      >
        {total === 0
          ? locale === "fr"
            ? "Gratuit · en cours"
            : "Free · pending"
          : locale === "fr"
            ? `${total} pts · en cours`
            : `${total} pts · pending`}
      </span>
    );
  }
  if (actions.length === 1 && actions[0] === "transcribe") {
    const freeRem = data.voiceFree?.remainingSeconds ?? 0;
    if (total === 0 && freeRem > 0) {
      const mins = formatVoiceMinutes(freeRem, locale);
      return <span className="point-cost point-cost-free">{locale === "fr" ? `Gratuit · ${mins}` : `Free · ${mins}`}</span>;
    }
    if (freeRem <= 0 && durationSeconds === undefined) {
      const perMin = data.prices.transcribe ?? data.voiceFree?.paidPointsPerMinute ?? 1;
      const insufficient = data.balance < perMin;
      return (
        <span
          className={"point-cost" + (insufficient ? " point-cost-insufficient" : "")}
          title={
            locale === "fr"
              ? insufficient
                ? `Solde insuffisant (${data.balance} pts). ${perMin} point par minute d’audio.`
                : `${perMin} point par minute d’audio (solde actuel : ${data.balance} points)`
              : insufficient
                ? `Insufficient balance (${data.balance} pts). ${perMin} point per audio minute.`
                : `${perMin} point per audio minute (current balance: ${data.balance} points)`
          }
        >
          {locale === "fr"
            ? insufficient
              ? `${perMin} pt / min · solde insuffisant`
              : `${perMin} pt / min`
            : insufficient
              ? `${perMin} pt / min · insufficient balance`
              : `${perMin} pt / min`}
        </span>
      );
    }
  }
  const badge = formatPointCostBadge({ total, balance: data.balance, lots: data.lots ?? [], locale });
  return (
    <span
      className={
        "point-cost" +
        (badge.tone === "free" ? " point-cost-free" : badge.tone === "insufficient" ? " point-cost-insufficient" : "")
      }
      title={badge.title || undefined}
    >
      {badge.label}
    </span>
  );
}

export function PointsBadge({onOpen,active=false}:{onOpen?:()=>void;active?:boolean}={}) {
  const { data } = useWallet();
  const { locale } = usePreferences();
  if (!data) return null;
  return <a href="/points" aria-current={active?"page":undefined} onClick={onOpen?event=>{if(event.button===0&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onOpen();}}:undefined} className="button button-outline small-button points-badge" aria-label={`${locale === "fr" ? "Mes points" : "My points"}: ${data.balance}`}><Coins size={16} aria-hidden="true" /><span>{data.balance} points</span></a>;
}

export function VoicePointPrice({ experience }: { experience: boolean }) {
  const { data, error, refresh } = useWallet();
  const { locale } = usePreferences();
  if (error || !data) return <p className="points-notice" role="status">{locale === "fr" ? error ? "Tarif de transcription indisponible. Aucun appel ne sera lancé sans vérification du tarif." : "Chargement du tarif de transcription…" : error ? "Transcription price unavailable. Pricing must be checked before starting." : "Loading transcription price…"}{error && <button type="button" className="text-button" onClick={()=>void refresh()}>{locale === "fr" ? "Réessayer" : "Retry"}</button>}</p>;
  if (!data.enabled) return <p className="points-notice">{locale === "fr" ? "Aucun point débité actuellement." : "No points currently charged."}</p>;
  const voicePerMin = data.prices.transcribe ?? data.voiceFree?.paidPointsPerMinute ?? 1;
  const freeRem = data.voiceFree?.remainingSeconds ?? 0;
  const freeTot = data.voiceFree?.totalSeconds ?? 0;
  if (freeRem > 0) {
    const remLabel = formatVoiceMinutes(freeRem, locale);
    const totLabel = formatVoiceMinutes(freeTot, locale);
    return <p className="points-notice">{locale === "fr"
      ? experience
        ? `Minutes audio offertes : ${remLabel} restantes sur ${totLabel} (0 point pour transcrire et structurer votre expérience). +5 min offertes tous les 10 points consommés. Après épuisement : ${voicePerMin} point par minute.`
        : `Minutes audio offertes : ${remLabel} restantes sur ${totLabel} (0 point pour cet audio, jusqu’à 5 min). +5 min offertes tous les 10 points consommés. Après épuisement : ${voicePerMin} point par minute.`
      : experience
        ? `Free voice time: ${remLabel} left of ${totLabel} (0 points to transcribe and structure your experience). +5 free minutes for every 10 points spent. After exhaustion: ${voicePerMin} point per minute.`
        : `Free voice time: ${remLabel} left of ${totLabel} (0 points for this audio, up to 5 min). +5 free minutes for every 10 points spent. After exhaustion: ${voicePerMin} point per minute.`}</p>;
  }
  return <p className="points-notice">{locale === "fr"
    ? `Minutes audio offertes épuisées — ${voicePerMin} point par minute d’audio (5 min max). Structurer votre expérience reste gratuit. +5 min offertes tous les 10 points consommés.`
    : `Free voice time used — ${voicePerMin} point per minute of audio (up to 5 min). Structuring your experience stays free. +5 free minutes for every 10 points spent.`}</p>;
}

export function PointsWallet({workspaceHref:_workspaceHref="/"}:{workspaceHref?:string}) {
  const { data, error, refresh } = useWallet();
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const [more, setMore] = useState<Wallet["history"]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [buyingPackId, setBuyingPackId] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [waiverAccepted, setWaiverAccepted] = useState(false);
  const [consentPrompted, setConsentPrompted] = useState(false);
  const consentGroupRef = useRef<HTMLDivElement | null>(null);
  const prevConsentIdentityRef = useRef<{ userId?: string; termsVersion?: string }>({});
  const [notice, setNotice] = useState("");
  const [celebration, setCelebration] = useState<{ points?: number; expiresAt?: string | null; sessionId?: string } | null>(null);
  const [celebrationLeaving, setCelebrationLeaving] = useState(false);
  const [resultPayload, setResultPayload] = useState<{ action: string; result: unknown } | null>(null);
  const [resultCopied, setResultCopied] = useState(false);
  const [resultOpen,setResultOpen]=useState(false),[resultBusy,setResultBusy]=useState(false),[resultError,setResultError]=useState(false);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [expiryOpen, setExpiryOpen] = useState(false);
  const resultSequence=useRef(0),resultTrigger=useRef<HTMLButtonElement|null>(null);
  const formattedResult = useMemo(
    () => (resultPayload ? formatOperationResult(resultPayload.action, resultPayload.result, fr ? "fr" : "en") : null),
    [resultPayload, fr],
  );
  const date = (value: string) => new Date(value).toLocaleString(locale === "fr" ? "fr-FR" : "en-GB");

  const activeTermsVersion = data?.termsVersion ?? TERMS_VERSION;
  const withdrawalPolicyMode = data?.withdrawalPolicyMode ?? "digital_content_waiver";
  const consentCopy = useMemo(
    () => getCheckoutConsentCopy(fr ? "fr" : "en", withdrawalPolicyMode, activeTermsVersion),
    [fr, withdrawalPolicyMode, activeTermsVersion],
  );

  useEffect(() => {
    const nextIdentity = { userId: data?.userId, termsVersion: activeTermsVersion };
    if (shouldResetCheckoutConsents(prevConsentIdentityRef.current, nextIdentity)) {
      setTermsAccepted(false);
      setWaiverAccepted(false);
      setConsentPrompted(false);
    }
    prevConsentIdentityRef.current = nextIdentity;
  }, [data?.userId, activeTermsVersion]);

  useEffect(() => {
    if (!celebration) return;
    const fadeTimer = window.setTimeout(() => setCelebrationLeaving(true), 19_600);
    const hideTimer = window.setTimeout(() => {
      setCelebrationLeaving(false);
      setCelebration(null);
    }, 20_000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [celebration]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get("checkout");
    const sessionId = params.get("session_id");
    if (!checkout) return;

    const cleanUrl = () => {
      params.delete("checkout");
      params.delete("session_id");
      const next = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${next ? `?${next}` : ""}`);
    };

    const timer = window.setTimeout(() => {
      if (checkout === "cancelled") {
        setNotice(fr ? "Paiement annulé. Aucun montant n’a été débité." : "Payment cancelled. Nothing was charged.");
        cleanUrl();
        return;
      }

      if (checkout === "success" && sessionId) {
        setNotice(fr ? "Confirmation de votre paiement en cours…" : "Confirming your payment…");
        void fetch("/api/stripe/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId }),
        })
          .then(async (r) => {
            if (!r.ok) throw new Error();
            const res = (await r.json()) as {
              fulfilled?: boolean;
              processing?: boolean;
              delayed?: boolean;
              points?: number;
              expiresAt?: string | null;
              sessionId?: string;
            };
            await refresh();
            window.dispatchEvent(new Event("points-updated"));
            if (!res.fulfilled && res.processing) {
              setNotice(
                res.delayed
                  ? fr
                    ? "Votre paiement est encore en cours de validation après 5 minutes. Notre équipe a été alertée automatiquement ; cliquez sur Actualiser ou contactez l’Assistance."
                    : "Your payment is still settling after 5 minutes. Our team has been alerted automatically; click Refresh or contact Support."
                  : fr
                    ? "Paiement en cours de confirmation par Stripe. Vos points apparaîtront dès validation (cliquez sur Actualiser dans quelques secondes)."
                    : "Payment confirmation is still being processed by Stripe. Your points will appear as soon as it settles (click Refresh in a few seconds).",
              );
              return;
            }
            setNotice("");
            setCelebrationLeaving(false);
            if (res.fulfilled && res.points) {
              setCelebration({
                points: res.points,
                expiresAt: res.expiresAt ?? null,
                sessionId: res.sessionId ?? sessionId,
              });
            } else {
              setCelebration({ expiresAt: res.expiresAt ?? null, sessionId: res.sessionId ?? sessionId });
            }
          })
          .catch(() => {
            setNotice(
              fr
                ? "Paiement reçu. Si votre solde ne s’est pas encore mis à jour, cliquez sur Actualiser dans quelques secondes."
                : "Payment received. If your balance has not updated yet, click Refresh in a few seconds.",
            );
          })
          .finally(cleanUrl);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fr, refresh]);

  async function startCheckout(packId: string, expectedFinalCents: number, expectedTotalPoints: number) {
    const missingTerms = !termsAccepted;
    const missingWaiver = consentCopy.waiverRequired && !waiverAccepted;
    if (missingTerms || missingWaiver) {
      setConsentPrompted(true);
      setNotice(
        fr
          ? "Veuillez cocher les cases d’accord requises ci-dessous avant de procéder au paiement."
          : "Please tick the required consent boxes below before proceeding to checkout.",
      );
      consentGroupRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setBuyingPackId(packId);
    setNotice("");
    try {
      const r = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packId,
          locale: fr ? "fr" : "en",
          termsAccepted: true,
          termsVersion: activeTermsVersion,
          withdrawalWaiverAccepted: consentCopy.waiverRequired ? true : waiverAccepted,
          expectedFinalCents,
          expectedTotalPoints,
        }),
      });
      if (!r.ok) {
        const errJson = (await r.json().catch(() => null)) as { error?: { code?: string } } | null;
        const code = errJson?.error?.code;
        if (code === "pack_price_changed") {
          await refresh();
          setNotice(
            fr
              ? "Le tarif ou le bonus de ce pack vient d’être mis à jour. Vérifiez le nouveau détail puis réessayez."
              : "This pack’s price or bonus was just updated. Please review the refreshed offer and retry.",
          );
          setBuyingPackId(null);
          return;
        }
        if (code === "terms_version_changed") {
          setTermsAccepted(false);
          setWaiverAccepted(false);
          setConsentPrompted(true);
          await refresh();
          setNotice(
            fr
              ? "Les conditions ont été mises à jour. Veuillez les consulter et confirmer à nouveau votre accord."
              : "The terms have been updated. Please review them and confirm your consent again.",
          );
          setBuyingPackId(null);
          return;
        }
        throw new Error();
      }
      const json = (await r.json()) as { url?: string };
      if (!json.url) throw new Error();
      window.location.assign(json.url);
    } catch {
      setNotice(fr ? "Impossible d’ouvrir la page de paiement Stripe. Réessayez." : "Could not start Stripe checkout. Please retry.");
      setBuyingPackId(null);
    }
  }
  async function loadMore() {
    if (!data) return;
    setBusy(true);
    try {
      const last = more.at(-1)?.id ?? data.history.at(-1)?.id;
      const response = await fetch(`/api/points?before=${last}`);
      if (!response.ok) throw new Error();
      const next = await response.json() as Wallet;
      setMore(current => [...current,...next.history]); setHasMore(next.history.length === 50);
    } catch { setNotice(fr ? "Impossible de charger la suite." : "Could not load more history."); }
    finally { setBusy(false); }
  }
  async function recover(id: string, trigger: HTMLButtonElement) {
    const sequence = ++resultSequence.current;
    resultTrigger.current = trigger;
    setResultOpen(true);
    setResultBusy(true);
    setResultError(false);
    setResultCopied(false);
    setResultPayload(null);
    try {
      const response = await fetch(`/api/points/result?id=${id}`);
      if (!response.ok) throw new Error();
      const operation = await response.json();
      if (!operation.result) throw new Error();
      if (sequence === resultSequence.current) {
        setResultPayload({ action: String(operation.action ?? ""), result: operation.result });
      }
    } catch {
      if (sequence === resultSequence.current) setResultError(true);
    } finally {
      if (sequence === resultSequence.current) setResultBusy(false);
    }
  }
  return <section className="points-page">
    <h1>{fr ? "Mes points" : "My points"}</h1>
    {celebration && (
      <section className={`purchase-celebration${celebrationLeaving ? " is-leaving" : ""}`} role="status" aria-live="polite">
        <div className="purchase-celebration-confetti" aria-hidden="true">
          <span>🎉</span><span>✨</span><span>🚀</span><span>💎</span><span>⭐</span><span>🎊</span><span>✨</span>
        </div>
        <div className="purchase-celebration-inner">
          <span className="purchase-celebration-icon" aria-hidden="true">🎉</span>
          <div className="purchase-celebration-body">
            <h2 className="purchase-celebration-title">
              {fr ? "Félicitations ! Votre recharge est prête !" : "Awesome! Your top-up is ready!"}
            </h2>
            {celebration.points ? (
              <div className="purchase-celebration-pills">
                <span className="purchase-celebration-pill">⚡ +{celebration.points} {fr ? "points IA" : "AI points"}</span>
              </div>
            ) : null}
            <p className="purchase-celebration-sub">
              {fr
                ? "✨ Vos crédits sont actifs dès maintenant — prêt à décrocher votre prochain poste ! 🚀"
                : "✨ Your credits are active right now — ready to land your next role! 🚀"}
            </p>
          </div>
          <button
            type="button"
            className="button button-quiet small-button"
            onClick={() => setCelebration(null)}
            aria-label={fr ? "Fermer" : "Close"}
          >
            ✕
          </button>
        </div>
        {celebration.expiresAt && Number.isFinite(Date.parse(celebration.expiresAt)) && (
          <p className="purchase-celebration-meta">
            {fr
              ? `Valable jusqu’au ${new Date(celebration.expiresAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`
              : `Valid until ${new Date(celebration.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`}
          </p>
        )}
        {celebration.sessionId && (
          <p className="purchase-celebration-meta">
            <a
              className="button button-outline small-button"
              href={`/api/points/receipt?sessionId=${encodeURIComponent(celebration.sessionId)}&download=1`}
            >
              <Download size={14} aria-hidden="true" />
              {fr ? "Télécharger la confirmation de contrat" : "Download contract confirmation"}
            </a>
          </p>
        )}
      </section>
    )}
    {error && <p role="alert">{fr ? "Le portefeuille est temporairement indisponible." : "The wallet is temporarily unavailable."} <button onClick={() => void refresh()}>{fr ? "Réessayer" : "Retry"}</button></p>}
    {!data && !error && <p role="status">{fr ? "Chargement…" : "Loading…"}</p>}
    {notice && <p role="status">{notice}</p>}
    {data && <>
      {!data.enabled && <p className="points-notice">{fr ? "Le système de points est en préparation. Aucun point n’est débité actuellement." : "Points are being prepared. No points are currently charged."}</p>}
      {!data.welcomeSeen && (() => {
        const welcomeAward = data.welcomePoints > 0 ? data.welcomePoints : data.balance > 0 ? data.balance : data.policy.welcome;
        return <section className="panel points-welcome"><h2>{fr ? "Bienvenue !" : "Welcome!"}</h2><p>{fr ? `Bienvenue : ${welcomeAward} points + 2 h d’audio offertes pour construire votre profil gratuitement. Vous ne dépensez des points que pour analyser des offres et générer vos documents prêts à postuler.` : `${welcomeAward} welcome points + 2 hours of free voice dictation are yours to build your profile. You only spend points on offer analysis and job-ready documents.`}</p><button className="button button-primary" onClick={async () => { const result = await fetch("/api/points",{method:"POST"}); if(result.ok) await refresh(); }}>{fr ? "J’ai compris" : "Got it"}</button></section>;
      })()}
      <section className="panel points-summary">
        <div>
          <div className="points-summary-balance-row">
            <h2>{data.balance} points</h2>
            <button
              type="button"
              className="points-icon-button"
              aria-label={fr ? "Validité de mes points" : "Points validity"}
              title={fr ? "Validité de mes points" : "Points validity"}
              onClick={() => setExpiryOpen(true)}
            >
              <CalendarClock size={17} aria-hidden="true" />
            </button>
          </div>
          <p>{fr ? "Disponibles" : "Available"}{data.reserved>0 && ` · ${data.reserved} ${fr ? "réservés pour des opérations en cours" : "reserved for ongoing operations"}`}</p>
        </div>
        <div className="points-summary-actions">
          <div className="points-summary-icon-row">
            <button
              type="button"
              className="points-icon-button"
              aria-label={fr ? "Historique des points" : "Points history"}
              title={fr ? "Historique des points" : "Points history"}
              onClick={() => setHistoryOpen(true)}
            >
              <History size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="points-icon-button"
              aria-label={fr ? "Tarifs et fonctionnement" : "Pricing and details"}
              title={fr ? "Tarifs et fonctionnement" : "Pricing and details"}
              onClick={() => setPricingOpen(true)}
            >
              <HelpCircle size={17} aria-hidden="true" />
            </button>
          </div>
          <button type="button" className="button button-outline" onClick={() => { setMore([]);setHasMore(true);void refresh(); }}><RefreshCw size={16}/>{fr ? "Actualiser" : "Refresh"}</button>
        </div>
      </section>
      <section id="packs">
        {(() => {
          const packValidityDays = data.policy.purchased_validity_days ?? 365;
          const fullCycleCost =
            (data.prices.analyze_job ?? 10) +
            (data.prices.rewrite_cv ?? 10) +
            (data.prices.generate_letter ?? 10);
          return <>
            <h2>{fr ? (data.enabled && data.balance === 0 ? "Recharger mes points — votre solde est épuisé" : "Packs de points disponibles") : (data.enabled && data.balance === 0 ? "Top up your points — your balance is empty" : "Available point packs")}</h2>
            <p>{data.paymentsEnabled ? (fr ? `Sans abonnement. Paiement sécurisé via Stripe${data.paymentsMode === "test" ? " (Mode test)" : ""}. Chaque pack acheté est valable ${packValidityDays} jours.` : `No subscription. Secure one-time checkout via Stripe${data.paymentsMode === "test" ? " (Test mode)" : ""}. Each purchased pack is valid for ${packValidityDays} days.`) : (fr ? `Sans abonnement. Chaque pack acheté est valable ${packValidityDays} jours. Paiement momentanément indisponible.` : `No subscription. Each purchased pack is valid for ${packValidityDays} days. Payments are temporarily unavailable.`)}</p>
            {data.paymentsEnabled && (
              <div ref={consentGroupRef} className="points-consent-group">
                <label className={`points-waiver-consent${consentPrompted && !termsAccepted ? " is-error" : ""}`}>
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => {
                      setTermsAccepted(e.target.checked);
                      if (e.target.checked && (!consentCopy.waiverRequired || waiverAccepted)) {
                        setConsentPrompted(false);
                        setNotice("");
                      }
                    }}
                  />
                  <span>
                    {fr ? (
                      <>
                        J’accepte les <Link href="/terms">Conditions Générales d’Utilisation et de Vente</Link> (version {activeTermsVersion}).
                      </>
                    ) : (
                      <>
                        I accept the <Link href="/terms">Terms of Use and Terms of Sale</Link> (version {activeTermsVersion}).
                      </>
                    )}
                  </span>
                </label>
                <label className={`points-waiver-consent${consentPrompted && consentCopy.waiverRequired && !waiverAccepted ? " is-error" : ""}`}>
                  <input
                    type="checkbox"
                    checked={waiverAccepted}
                    onChange={(e) => {
                      setWaiverAccepted(e.target.checked);
                      if (e.target.checked && termsAccepted) {
                        setConsentPrompted(false);
                        setNotice("");
                      }
                    }}
                  />
                  <span>{consentCopy.waiverLabel}</span>
                </label>
              </div>
            )}
            <div className="points-packs" style={{ marginTop: 22 }}>{(data.packs ?? []).map(pack => { const pricing = effectivePackPrice(pack); const isFeatured = pack.featured ?? pack.id === "medium"; const cardValidityDays = effectivePackValidityDays(pack, packValidityDays); return <article className={packCardClassName(isFeatured, pricing)} key={pack.id}><PackCardBody pack={pack} pricing={pricing} locale={locale} fullCycleCost={fullCycleCost} isFeatured={isFeatured} />{data.paymentsEnabled ? <button type="button" className={"button points-pack-cta " + (isFeatured ? "button-primary" : "button-outline")} disabled={buyingPackId !== null} onClick={() => void startCheckout(pack.id, pricing.finalCents, pricing.totalPoints)}>{buyingPackId === pack.id ? (fr ? "Redirection vers Stripe…" : "Redirecting to Stripe…") : (fr ? "Acheter ce pack" : "Buy this pack")}</button> : <button className="button button-outline points-pack-cta" disabled>{fr ? "Bientôt disponible" : "Coming soon"}</button>}<p className="points-pack-validity">{fr ? `Valable ${cardValidityDays} jours` : `Valid ${cardValidityDays} days`}</p></article>; })}</div>
            <div className="points-free-callout">
              <div className="points-free-callout-body">
                <span className="points-free-callout-icon" aria-hidden="true">
                  <CheckCircle2 size={18} />
                </span>
                <p>
                  <strong>{fr ? "Construire votre profil est gratuit : " : "Building your profile is free: "}</strong>
                  {fr
                    ? "import de CV, dictée vocale, structuration et revue d’expériences, édition manuelle, export PDF/Word et partage — sans dépenser de points."
                    : "CV import, voice entry, experience structuring & review, manual editing, PDF/Word export, and sharing — without spending points."}
                </p>
              </div>
              {!data.paymentsEnabled && <Link href="/support?purpose=points" className="button button-outline small-button">{fr ? "Contacter l’assistance" : "Contact support"}</Link>}
            </div>
          </>;
        })()}
      </section>
      {expiryOpen && (
        <Dialog open onOpenChange={setExpiryOpen}>
          <DialogContent scrollable className="profile-share-dialog points-info-dialog" closeLabel={fr ? "Fermer" : "Close"}>
            <DialogHeader>
              <DialogTitle>{fr ? "Validité de mes points" : "Point expiry"}</DialogTitle>
              <DialogDescription>
                {fr
                  ? "Les points qui expirent en premier sont utilisés en premier. Un nouvel achat ne prolonge pas les anciens lots."
                  : "Points expiring first are spent first. A new purchase does not extend existing lots."}
              </DialogDescription>
            </DialogHeader>
            {data.lots.length === 0 ? (
              <p>{fr ? "Aucun lot disponible." : "No available lots."}</p>
            ) : (
              <ul className="points-lots">
                {data.lots.map((lot) => (
                  <li key={lot.id}>
                    <strong>{lot.remaining} points</strong>
                    <span>{fr ? "Expiration" : "Expires"} : {date(lot.expires_at)}</span>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="button button-quiet" onClick={() => setExpiryOpen(false)}>
              {fr ? "Fermer" : "Close"}
            </button>
          </DialogContent>
        </Dialog>
      )}
      {pricingOpen && (() => {
        const analyzePrice = data.prices.analyze_job ?? 10;
        const cvPrice = data.prices.rewrite_cv ?? 10;
        const letterPrice = data.prices.generate_letter ?? 10;
        const completeAppPrice = analyzePrice + cvPrice + letterPrice;
        const interviewPrepPrice = data.prices.prepare_interview ?? 10;
        const interviewDebriefPrice = data.prices.interview_report ?? 5;
        const extractPrice = data.prices.extract_profile ?? 25;
        const structurePrice = data.prices.structure_experience ?? 5;
        const reviewPrice = data.prices.review_experience ?? 3;
        const regenPrice = data.prices.regenerate_experience ?? 3;
        const transcribePrice = data.prices.transcribe ?? 1;
        const tieredLabel = (quota: string, price: number) =>
          price > 0
            ? fr
              ? `${quota}, puis ${price} pts`
              : `${quota}, then ${price} pts`
            : fr
              ? "Gratuit"
              : "Free";

        return (
          <Dialog open onOpenChange={setPricingOpen}>
            <DialogContent scrollable className="profile-share-dialog points-info-dialog" closeLabel={fr ? "Fermer" : "Close"}>
              <DialogHeader>
                <DialogTitle>{fr ? "Tarifs des fonctionnalités" : "Feature prices"}</DialogTitle>
                <DialogDescription>
                  {fr
                    ? "Vous ne dépensez des points que sur vos livrables de candidature et la préparation d’entretien."
                    : "You only spend points on job-ready application deliverables and interview preparation."}
                </DialogDescription>
              </DialogHeader>
              <div className="points-pricing-groups">
                <section className="points-pricing-group">
                  <h3>{fr ? "Coût d’une candidature" : "Your application costs"}</h3>
                  <ul className="points-pricing-rows">
                    <li>
                      <span>{fr ? "Analyser une offre d’emploi" : "Analyze a job offer"}</span>
                      <strong>{analyzePrice} pts</strong>
                    </li>
                    <li>
                      <span>{fr ? "Adapter votre CV" : "Tailor your CV"}</span>
                      <strong>{cvPrice} pts</strong>
                    </li>
                    <li>
                      <span>{fr ? "Rédiger une lettre de motivation" : "Write a cover letter"}</span>
                      <strong>{letterPrice} pts</strong>
                    </li>
                    <li className="is-total">
                      <span>{fr ? "Candidature complète" : "Complete application"}</span>
                      <strong>{completeAppPrice} pts</strong>
                    </li>
                  </ul>
                </section>

                <section className="points-pricing-group">
                  <h3>{fr ? "Préparation aux entretiens" : "Interview preparation"}</h3>
                  <ul className="points-pricing-rows">
                    <li>
                      <span>{fr ? "Préparer un entretien" : "Prepare for an interview"}</span>
                      <strong>{interviewPrepPrice} pts</strong>
                    </li>
                    <li>
                      <span>{fr ? "Compte rendu d’entretien" : "Interview debrief"}</span>
                      <strong>{interviewDebriefPrice} pts</strong>
                    </li>
                  </ul>
                </section>

                <section className="points-pricing-group">
                  <h3>{fr ? "Inclus gratuitement" : "Included for free"}</h3>
                  <ul className="points-pricing-free-list">
                    <li>
                      <Check size={15} aria-hidden="true" />
                      <span>{fr ? "Création et modification du profil" : "Profile creation and editing"}</span>
                    </li>
                    <li>
                      <Check size={15} aria-hidden="true" />
                      <span>{fr ? "2 heures de transcription vocale, sans expiration" : "2 hours of voice transcription, no expiry"}</span>
                    </li>
                    <li>
                      <Check size={15} aria-hidden="true" />
                      <span>{fr ? "Construction du profil assistée par IA (dans les quotas gratuits)" : "AI-assisted profile building within free quotas"}</span>
                    </li>
                    <li>
                      <Check size={15} aria-hidden="true" />
                      <span>{fr ? "Exports PDF et Word" : "PDF and Word exports"}</span>
                    </li>
                    <li>
                      <Check size={15} aria-hidden="true" />
                      <span>{fr ? "Partage de documents" : "Document sharing"}</span>
                    </li>
                    <li>
                      <Check size={15} aria-hidden="true" />
                      <span>{fr ? "Correction et clarification de texte" : "Text corrections"}</span>
                    </li>
                  </ul>
                </section>

                <div className="points-pricing-accordions">
                  <details className="points-pricing-details">
                    <summary>{fr ? "Voir les quotas gratuits" : "View free usage limits"}</summary>
                    <ul className="points-pricing-rows">
                      <li>
                        <span>{fr ? "Extraire un profil depuis un CV" : "Extract a profile from a CV"}</span>
                        <strong>{tieredLabel(fr ? "3/jour · 15/mois gratuits" : "3/day · 15/month free", extractPrice)}</strong>
                      </li>
                      <li>
                        <span>{fr ? "Préparer une expérience depuis un texte" : "Prepare an experience from text"}</span>
                        <strong>{tieredLabel(fr ? "30/mois gratuits" : "30/month free", structurePrice)}</strong>
                      </li>
                      <li>
                        <span>{fr ? "Revoir une expérience avec l’IA" : "Review an experience with AI"}</span>
                        <strong>{tieredLabel(fr ? "30/mois gratuits" : "30/month free", reviewPrice)}</strong>
                      </li>
                      <li>
                        <span>{fr ? "Régénérer une proposition d’expérience" : "Regenerate an experience proposal"}</span>
                        <strong>{tieredLabel(fr ? "3 essais gratuits" : "3 free retries", regenPrice)}</strong>
                      </li>
                    </ul>
                  </details>

                  <details className="points-pricing-details">
                    <summary>{fr ? "Voir les bonus et limites audio" : "View voice rewards and limits"}</summary>
                    <ul className="points-pricing-rows">
                      {data.voiceFree && (
                        <li>
                          <span>{fr ? "Votre solde audio offert" : "Your remaining free voice"}</span>
                          <strong>
                            {formatVoiceMinutes(data.voiceFree.remainingSeconds, locale)} /{" "}
                            {formatVoiceMinutes(data.voiceFree.totalSeconds, locale)}
                          </strong>
                        </li>
                      )}
                      <li>
                        <span>{fr ? "Crédit de bienvenue" : "Welcome allowance"}</span>
                        <strong>{fr ? "2 h offertes, sans expiration" : "2 h free, no expiry"}</strong>
                      </li>
                      <li>
                        <span>{fr ? "Bonus à l’usage" : "Usage bonus"}</span>
                        <strong>{fr ? "+5 min / 10 pts (300 min max)" : "+5 min / 10 pts (300 min max)"}</strong>
                      </li>
                      <li>
                        <span>{fr ? "Au-delà des minutes offertes" : "After free minutes"}</span>
                        <strong>{fr ? `${transcribePrice} pt / min (5 min max)` : `${transcribePrice} pt / min (up to 5 min)`}</strong>
                      </li>
                      <li>
                        <span>{fr ? "Limites quotidiennes" : "Daily caps"}</span>
                        <strong>
                          {fr
                            ? "30 min/j avant achat · 2 h/j après achat · 8 h/j payant"
                            : "30 min/day before purchase · 2 h/day after · 8 h/day paid"}
                        </strong>
                      </li>
                    </ul>
                  </details>
                </div>
              </div>
              <button type="button" className="button button-quiet" onClick={() => setPricingOpen(false)}>
                {fr ? "Fermer" : "Close"}
              </button>
            </DialogContent>
          </Dialog>
        );
      })()}
      {historyOpen && (
        <Dialog open onOpenChange={setHistoryOpen}>
          <DialogContent scrollable className="profile-share-dialog points-info-dialog" closeLabel={fr ? "Fermer" : "Close"}>
            <DialogHeader>
              <DialogTitle>{fr ? "Historique" : "History"}</DialogTitle>
              <DialogDescription>
                {fr
                  ? "Les expirations restent visibles. Une réservation libérée n’est pas une consommation."
                  : "Expirations remain visible. A released reservation is not a charge."}
              </DialogDescription>
            </DialogHeader>
            {(() => {
              const rows = [...data.history, ...more].filter(
                (row, index, list) => list.findIndex((r) => r.id === row.id) === index,
              );
              if (rows.length === 0) {
                return <p>{fr ? "Aucune opération enregistrée pour le moment." : "No transactions recorded yet."}</p>;
              }
              const confirmedPurchases = (data.purchases ?? []).filter((p) => p.hasContract);
              return (
                <>
                  {confirmedPurchases.length > 0 && (
                    <section style={{ marginBottom: 14 }}>
                      <h3 style={{ fontSize: "0.9rem", marginBottom: 6 }}>
                        {fr ? "Confirmations de contrat archivées" : "Archived contract confirmations"}
                      </h3>
                      <ul className="points-history">
                        {confirmedPurchases.map((p) => (
                          <li key={p.sessionId}>
                            <div>
                              <strong>{p.purchaseRef}</strong>
                              <small>
                                {date(p.createdAt)} · +{p.points} pts · {(p.amountCents / 100).toFixed(2)} {p.currency.toUpperCase()}
                              </small>
                            </div>
                            <a
                              className="button button-outline small-button"
                              href={`/api/points/receipt?sessionId=${encodeURIComponent(p.sessionId)}&download=1`}
                            >
                              <Download size={14} aria-hidden="true" />
                              {fr ? "Confirmation" : "Confirmation"}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  <ul className="points-history">
                  {rows.map((row) => {
                    const purchasePack = row.description.startsWith("purchase:")
                      ? (data.packs ?? []).find((p) => p.id === row.description.slice("purchase:".length))
                      : undefined;
                    const rowTitle =
                      row.description === "welcome"
                        ? fr
                          ? "Points de bienvenue"
                          : "Welcome points"
                        : row.description === "expiration"
                          ? fr
                            ? "Points expirés"
                            : "Expired points"
                          : row.description.startsWith("purchase:")
                            ? fr
                              ? purchasePack
                                ? `Achat de pack — ${packDisplayName(purchasePack, locale)}`
                                : "Achat de pack de points"
                              : purchasePack
                                ? `Pack purchase — ${packDisplayName(purchasePack, locale)}`
                                : "Point pack purchase"
                            : actionLabel(row.description, locale);
                    return (
                      <li key={row.id}>
                        <div>
                          <strong>{rowTitle}</strong>
                          <small>
                            {date(row.created_at)} ·{" "}
                            {row.kind === "released"
                              ? fr
                                ? "Réservation libérée"
                                : "Reservation released"
                              : row.kind === "refund"
                                ? fr
                                  ? "Remboursement"
                                  : "Refund"
                                : row.kind === "refund_clawback"
                                  ? fr
                                    ? "Ajustement remboursement"
                                    : "Refund adjustment"
                                  : row.kind === "grant"
                                    ? fr
                                      ? "Attribution"
                                      : "Grant"
                                    : row.kind === "expiration"
                                      ? fr
                                        ? "Expiration"
                                        : "Expiry"
                                      : fr
                                        ? "Consommation"
                                        : "Consumption"}
                          </small>
                        </div>
                        <strong>
                          {row.amount > 0 ? "+" : ""}
                          {row.amount}
                        </strong>
                        {row.kind === "consumption" && row.operation_id && (
                          <button
                            type="button"
                            className="button button-outline small-button"
                            onClick={(event) => void recover(row.operation_id!, event.currentTarget)}
                          >
                            {fr ? "Voir le résultat" : "View result"}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                </>
              );
            })()}
            {data.history.length === 50 && hasMore && (
              <button type="button" className="button button-outline" disabled={busy} onClick={() => void loadMore()}>
                {fr ? "Afficher la suite" : "Load more"}
              </button>
            )}
            <button type="button" className="button button-quiet" onClick={() => setHistoryOpen(false)}>
              {fr ? "Fermer" : "Close"}
            </button>
          </DialogContent>
        </Dialog>
      )}
      {resultOpen && (
        <Dialog open onOpenChange={(open) => { if (!open) { resultSequence.current++; setResultOpen(false); } }}>
          <DialogContent
            scrollable
            className="profile-share-dialog points-info-dialog"
            closeLabel={fr ? "Fermer" : "Close"}
            onCloseAutoFocus={(event) => { event.preventDefault(); resultTrigger.current?.focus(); }}
          >
            <DialogHeader>
              <DialogTitle>{formattedResult?.title ?? (fr ? "Résultat conservé" : "Saved result")}</DialogTitle>
              <DialogDescription>
                {formattedResult?.subtitle || (fr ? "Copie lisible du résultat de cette opération." : "Readable copy of this saved operation.")}
              </DialogDescription>
            </DialogHeader>
            {resultBusy && <p role="status">{fr ? "Chargement…" : "Loading…"}</p>}
            {resultError && (
              <p role="alert">
                {fr ? "Résultat indisponible. Fermez puis réessayez depuis cette opération." : "Result unavailable. Close and retry from this operation."}
              </p>
            )}
            {formattedResult && (
              <div className="points-result-view">
                {formattedResult.badges.length > 0 && (
                  <div className="points-result-badges">
                    {formattedResult.badges.map((badge, idx) => (
                      <span
                        key={`${badge.label}-${idx}`}
                        className={`points-result-badge${badge.tone === "good" ? " is-good" : badge.tone === "warn" ? " is-warn" : ""}`}
                      >
                        {badge.label}
                      </span>
                    ))}
                  </div>
                )}
                {formattedResult.sections.map((section, sIdx) => (
                  <section key={`${section.heading ?? "sec"}-${sIdx}`} className="points-result-section">
                    {section.heading && <h3>{section.heading}</h3>}
                    {section.body && <p style={{ whiteSpace: "pre-wrap" }}>{section.body}</p>}
                    {section.items && section.items.length > 0 && (
                      <ul className="points-result-list">
                        {section.items.map((item, iIdx) => (
                          <li key={iIdx}>
                            {(item.title || item.badge) && (
                              <div className="points-result-item-head">
                                {item.title && <strong>{item.title}</strong>}
                                {item.badge && <span className="points-result-item-badge">{item.badge}</span>}
                              </div>
                            )}
                            {item.detail && <p style={{ whiteSpace: "pre-wrap" }}>{item.detail}</p>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                ))}
                <div className="points-result-actions">
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(formattedResult.plainText).then(() => {
                        setResultCopied(true);
                        window.setTimeout(() => setResultCopied(false), 2000);
                      }).catch(() => {});
                    }}
                  >
                    {resultCopied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                    {resultCopied ? (fr ? "Copié !" : "Copied!") : (fr ? "Copier le texte" : "Copy text")}
                  </button>
                  <a
                    className="button button-outline"
                    download={formattedResult.filename}
                    href={`data:text/plain;charset=utf-8,${encodeURIComponent(formattedResult.plainText)}`}
                  >
                    <Download size={15} aria-hidden="true" />
                    {fr ? "Télécharger (.txt)" : "Download (.txt)"}
                  </a>
                </div>
              </div>
            )}
            <button type="button" className="button button-quiet" onClick={() => { resultSequence.current++; setResultOpen(false); }}>
              {fr ? "Fermer" : "Close"}
            </button>
          </DialogContent>
        </Dialog>
      )}
    </>}
  </section>;
}

export function PointsAvailabilityNotice() {
 const {error,refresh}=useWallet();const {locale}=usePreferences();const [retrying,setRetrying]=useState(false);
 if(!error)return null;
 return <div className="workspace-recovery-notice" role="status"><p>{locale==="fr"?"Les tarifs IA sont indisponibles. Le tarif doit être vérifié avant toute utilisation payante.":"AI prices are unavailable. Pricing must be checked before a paid request."}</p><button type="button" className="button button-outline" disabled={retrying} onClick={async()=>{setRetrying(true);await refresh();window.dispatchEvent(new Event("points-updated"));setRetrying(false);}}>{locale==="fr"?(retrying?"Rechargement…":"Réessayer les tarifs"):(retrying?"Reloading…":"Retry prices")}</button></div>;
}
