import { effectiveActionPrice, type PointAction, type Wallet } from "./catalog.ts";

export function isValidActionPrice(
  action: PointAction,
  wallet: Pick<Wallet, "enabled" | "prices" | "voiceFree"> | null | undefined,
): boolean {
  if (!wallet) return false;
  if (!wallet.enabled) return true;
  const price = effectiveActionPrice(action, wallet);
  return Number.isSafeInteger(price) && price >= 0;
}

export function formatPriceChangedMessage(oldPrice: number, newPrice: number, locale: string): string {
  return locale === "en"
    ? `The price changed (${oldPrice} → ${newPrice} pts). Review the new price and click again to confirm.`
    : `Le tarif a changé (${oldPrice} → ${newPrice} pts). Vérifiez le nouveau prix puis relancez la demande.`;
}

export function pointsMessage(code: string, locale: string) {
  const messages: Record<string, [string,string]> = {
    points_unavailable: ["Le service de points est indisponible. Aucun nouvel appel IA n’a été lancé.", "Points are unavailable. No new AI request was started."],
    points_insufficient: ["Votre solde de points est insuffisant. Consultez Mes points.", "Insufficient points. Open My points."],
    points_running: ["Cette opération est encore en cours. Réessayez plus tard avec la même demande.", "This operation is still running. Retry the same request later."],
    points_price_changed: ["Le tarif a changé. Relancez la demande pour confirmer le nouveau prix.", "The price changed. Start again to confirm the new price."],
    points_session_changed: ["Votre session a changé ou a expiré. Actualisez la page et reconnectez-vous avant de relancer la demande.", "Your session changed or expired. Refresh the page and sign in again before retrying."],
    points_recovery_pending: ["Le résultat est en cours de sauvegarde. Réessayez la même demande ou consultez Mes points.", "The result is being saved. Retry the same request or open My points."],
    points_cancelled: ["Opération annulée. Aucun point consommé.", "Cancelled. No points consumed."],
    points_result_deleted: ["Ce résultat a été supprimé avec les données du profil. Une nouvelle demande sera une nouvelle opération.", "This result was deleted with your profile data. A new request will be a new operation."],
    points_voice_limit: ["La limite quotidienne de transcription (2 h/jour) est atteinte. Vous pourrez reprendre demain. Vos points n’ont pas été débités.", "The daily transcription limit (2 h/day) was reached. You can continue tomorrow. Your points were not charged."],
    points_voice_limit_free: ["Vous avez atteint la limite quotidienne d’audio (30 min/jour). Revenez demain pour continuer l’enregistrement vocal, ou tapez votre texte directement. Vos points n’ont pas été débités.", "You reached today’s voice limit (30 min/day). You can come back tomorrow to keep recording, or type your text directly. Your points were not charged."],
    points_voice_limit_safety: ["Vous avez atteint la limite de sécurité de 8 h d’audio sur 24 h. Prenez une pause, soufflez un peu : vous pourrez reprendre demain ou continuer en tapant votre texte. Vos points n’ont pas été débités.", "You reached the 8-hour daily voice safety limit. Take a breath and a short break — you can continue tomorrow or switch to typing. Your points were not charged."],
    points_fair_use_limit: ["La limite d’usage équitable mensuelle pour cette action gratuite est atteinte. Vous pouvez modifier votre profil directement ou réessayer le mois prochain.", "The monthly fair-use limit for this free action has been reached. You can edit your profile directly or try again next month."],
  };
  return messages[code]?.[locale === "en" ? 1 : 0] ?? code;
}
const pending = new Map<string, { id: string; price: number }>();
export function pointsFailure(code: string, locale: string, amounts?: { balance: number; price: number }) {
  if (code === "points_insufficient" && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("points-insufficient", { detail: amounts }));
  }
  return new Error(pointsMessage(code, locale));
}

export type AuthorizedPointsGrant = {
  headers: Record<string, string>;
  complete: () => void;
};

export type AuthorizePointsOptions = {
  expectedPrice?: number;
  expectedUserId?: string;
  preAuthorized?: AuthorizedPointsGrant;
  durationSeconds?: number;
  regenerationCount?: number;
};

/**
 * Atomically validates and pre-authorizes a batch of paid AI actions (e.g. CV + Letter)
 * against a SINGLE live wallet snapshot BEFORE any `/api/ai` request is sent:
 * - If ANY item's price changed from `expectedPrice`, or combined balance is insufficient,
 *   throws BEFORE committing ANY pending operation or returning ANY grant.
 * - Eliminates the race window between a separate price check and per-doc authorization.
 */
export async function authorizePointsBatch(
  items: Array<{
    key: string;
    action: PointAction;
    fingerprint: string;
    expectedPrice?: number;
  }>,
  locale: string,
  options?: { expectedUserId?: string; signal?: AbortSignal },
): Promise<Record<string, AuthorizedPointsGrant>> {
  const status = await fetch("/api/points/status", { signal: options?.signal, cache: "no-store" });
  if (!status.ok) throw new Error(pointsMessage("points_unavailable", locale));
  if (!(await status.json()).enabled) {
    return Object.fromEntries(items.map((item) => [item.key, { headers: {}, complete: () => {} }]));
  }
  const response = await fetch("/api/points", { signal: options?.signal, cache: "no-store" });
  if (!response.ok) throw new Error(pointsMessage("points_unavailable", locale));
  const wallet = (await response.json()) as Wallet;
  if (options?.expectedUserId && wallet.userId !== options.expectedUserId) {
    if (typeof window !== "undefined") window.dispatchEvent(new Event("points-updated"));
    throw new Error(pointsMessage("points_session_changed", locale));
  }

  // Phase 1: Validate EVERY item and combined balance BEFORE mutating pending state.
  const prepared: Array<{
    itemKey: string;
    storageKey: string;
    previous?: { id: string; price: number };
    price: number;
  }> = [];
  let totalNewPrice = 0;

  for (const item of items) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(item.action + item.fingerprint));
    const storageKey =
      "career-points:" +
      wallet.userId +
      ":" +
      Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    let previous = pending.get(storageKey);
    try {
      previous ??= JSON.parse(sessionStorage.getItem(storageKey) || "null") ?? undefined;
    } catch {
      /* storage unavailable */
    }
    const currentPrice = effectiveActionPrice(item.action, wallet);
    if (!previous && (!Number.isSafeInteger(currentPrice) || currentPrice < 0)) {
      throw new Error(pointsMessage("points_unavailable", locale));
    }
    if (!previous && typeof item.expectedPrice === "number" && currentPrice !== item.expectedPrice) {
      if (typeof window !== "undefined") window.dispatchEvent(new Event("points-updated"));
      throw new Error(formatPriceChangedMessage(item.expectedPrice, currentPrice, locale));
    }
    const price = previous?.price ?? currentPrice;
    if (!Number.isSafeInteger(price) || price < 0) {
      throw new Error(pointsMessage("points_unavailable", locale));
    }
    if (!previous && price > 0) totalNewPrice += price;
    prepared.push({ itemKey: item.key, storageKey, previous, price });
  }

  if (totalNewPrice > 0 && wallet.balance < totalNewPrice) {
    throw pointsFailure("points_insufficient", locale, { balance: wallet.balance, price: totalNewPrice });
  }
  options?.signal?.throwIfAborted();

  // Phase 2: All checks passed — commit all pending operations atomically.
  const grants: Record<string, AuthorizedPointsGrant> = {};
  for (const entry of prepared) {
    const operation = entry.previous ?? { id: crypto.randomUUID(), price: entry.price };
    pending.set(entry.storageKey, operation);
    try {
      sessionStorage.setItem(entry.storageKey, JSON.stringify(operation));
    } catch {
      /* memory still prevents double debit */
    }
    grants[entry.itemKey] = {
      headers: { "X-Points-Operation": operation.id, "X-Points-Price": String(operation.price) },
      complete: () => {
        pending.delete(entry.storageKey);
        try {
          sessionStorage.removeItem(entry.storageKey);
        } catch {
          /* storage unavailable */
        }
        if (typeof window !== "undefined") window.dispatchEvent(new Event("points-updated"));
      },
    };
  }
  return grants;
}

/**
 * Verifies one or more displayed action prices against the live wallet BEFORE
 * launching any paid AI call (prevents partial dispatch when one of two
 * documents changed price between render and click).
 */
export async function verifyExpectedPrices(
  items: Array<{ action: PointAction; expectedPrice?: number }>,
  locale: string,
  options?: { expectedUserId?: string; signal?: AbortSignal },
): Promise<{ enabled: boolean; userId?: string; prices: Partial<Record<PointAction, number>> }> {
  const status = await fetch("/api/points/status", { signal: options?.signal, cache: "no-store" });
  if (!status.ok) throw new Error(pointsMessage("points_unavailable", locale));
  if (!(await status.json()).enabled) return { enabled: false, prices: {} };
  const response = await fetch("/api/points", { signal: options?.signal, cache: "no-store" });
  if (!response.ok) throw new Error(pointsMessage("points_unavailable", locale));
  const wallet = (await response.json()) as Wallet;
  if (options?.expectedUserId && wallet.userId !== options.expectedUserId) {
    if (typeof window !== "undefined") window.dispatchEvent(new Event("points-updated"));
    throw new Error(pointsMessage("points_session_changed", locale));
  }
  const prices: Partial<Record<PointAction, number>> = {};
  for (const item of items) {
    if (!isValidActionPrice(item.action, wallet)) {
      throw new Error(pointsMessage("points_unavailable", locale));
    }
    const currentPrice = effectiveActionPrice(item.action, wallet);
    prices[item.action] = currentPrice;
    if (typeof item.expectedPrice === "number" && currentPrice !== item.expectedPrice) {
      if (typeof window !== "undefined") window.dispatchEvent(new Event("points-updated"));
      throw new Error(formatPriceChangedMessage(item.expectedPrice, currentPrice, locale));
    }
  }
  return { enabled: true, userId: wallet.userId, prices };
}

export async function authorizePoints(
  action: PointAction,
  fingerprint: string,
  locale: string,
  signal?: AbortSignal,
  options?: AuthorizePointsOptions,
) {
  const status = await fetch("/api/points/status", { signal, cache: "no-store" });
  if (!status.ok) throw new Error(pointsMessage("points_unavailable", locale));
  if (!(await status.json()).enabled) return { headers: {} as Record<string,string>, complete: () => {} };
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(action + fingerprint));
  const response = await fetch("/api/points", { signal, cache: "no-store" });
  if (!response.ok) throw new Error(pointsMessage("points_unavailable", locale));
  const wallet = await response.json() as Wallet;
  if (options?.expectedUserId && wallet.userId !== options.expectedUserId) {
    if (typeof window !== "undefined") window.dispatchEvent(new Event("points-updated"));
    throw new Error(pointsMessage("points_session_changed", locale));
  }
  const key = "career-points:" + wallet.userId + ":" + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
  let previous = pending.get(key);
  // Keep an operation identifier across reloads, but never store input text here.
  try { previous ??= JSON.parse(sessionStorage.getItem(key) || "null") ?? undefined; } catch { /* storage unavailable */ }
  const currentPrice = effectiveActionPrice(action, wallet, {
    durationSeconds: options?.durationSeconds,
    regenerationCount: options?.regenerationCount,
  });
  if (!previous && (!Number.isSafeInteger(currentPrice) || currentPrice < 0)) {
    throw new Error(pointsMessage("points_unavailable", locale));
  }
  if (!previous && typeof options?.expectedPrice === "number" && currentPrice !== options.expectedPrice) {
    if (typeof window !== "undefined") window.dispatchEvent(new Event("points-updated"));
    throw new Error(formatPriceChangedMessage(options.expectedPrice, currentPrice, locale));
  }
  const price = previous?.price ?? currentPrice;
  if (!Number.isSafeInteger(price) || price < 0) throw new Error(pointsMessage("points_unavailable", locale));
  if (!previous && price > 0) {
    if (wallet.balance < price) throw pointsFailure("points_insufficient", locale, { balance: wallet.balance, price });
  }
  signal?.throwIfAborted();
  const operation = previous ?? { id: crypto.randomUUID(), price };
  pending.set(key, operation);
  try { sessionStorage.setItem(key, JSON.stringify(operation)); } catch { /* memory still prevents double debit */ }
  return {
    headers: { "X-Points-Operation": operation.id, "X-Points-Price": String(operation.price) },
    complete: () => {
      pending.delete(key);
      try { sessionStorage.removeItem(key); } catch { /* storage unavailable */ }
      if (typeof window !== "undefined") window.dispatchEvent(new Event("points-updated"));
    },
  };
}

/**
 * Checks live balance BEFORE starting a voice recording or uploading a saved audio file
 * so a user with 0 free voice minutes and insufficient points is warned immediately
 * before speaking.
 */
export async function ensureVoiceBalanceAvailable(
  locale: string,
  durationSeconds = 60,
  signal?: AbortSignal,
): Promise<void> {
  const status = await fetch("/api/points/status", { signal, cache: "no-store" });
  if (!status.ok) throw new Error(pointsMessage("points_unavailable", locale));
  if (!(await status.json()).enabled) return;
  const response = await fetch("/api/points", { signal, cache: "no-store" });
  if (!response.ok) throw new Error(pointsMessage("points_unavailable", locale));
  const wallet = (await response.json()) as Wallet;
  const needed = effectiveActionPrice("transcribe", wallet, { durationSeconds });
  if (needed > 0 && wallet.balance < needed) {
    throw pointsFailure("points_insufficient", locale, { balance: wallet.balance, price: needed });
  }
}
