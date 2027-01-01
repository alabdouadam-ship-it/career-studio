import type { Wallet } from "./catalog.ts";

export type WalletFetchResponse = {
  status: number;
  ok: boolean;
  json: () => Promise<Wallet>;
};

export type WalletFetcher = (signal: AbortSignal) => Promise<WalletFetchResponse>;

export class StaleWalletResponseError extends Error {
  constructor() {
    super("wallet_stale_response");
    this.name = "StaleWalletResponseError";
  }
}

export class WalletUnauthorizedError extends Error {
  constructor() {
    super("wallet_unauthorized");
    this.name = "WalletUnauthorizedError";
  }
}

export type WalletCacheEvent = {
  kind: "cleared" | "unauthorized" | "updated";
  epoch: number;
  wallet: Wallet | null;
};

/**
 * Epoch-fenced, abort-aware, subscribable wallet cache:
 * - Stale responses (200, 401, 403, or 500) from a previous epoch (User A) are
 *   discarded via `StaleWalletResponseError` without touching User B's cache or UI.
 * - Active-session 401/403 immediately clears the cache AND notifies all mounted
 *   subscribers (`kind: "unauthorized"`) so old balances/prices/buttons disappear at once.
 */
export function createWalletCache(fetcher: WalletFetcher) {
  let cached: { userId: string; wallet: Wallet; epoch: number } | null = null;
  let epoch = 0;
  let latestRequestId = 0;
  let latestAppliedRequestId = 0;
  let inFlight: {
    epoch: number;
    requestId: number;
    controller: AbortController;
    promise: Promise<Wallet>;
  } | null = null;
  const listeners = new Set<(event: WalletCacheEvent) => void>();

  function emit(event: WalletCacheEvent) {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        /* ignore subscriber errors */
      }
    }
  }

  function subscribe(listener: (event: WalletCacheEvent) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function clearInternal(emitKind: "cleared" | "unauthorized") {
    epoch += 1;
    if (inFlight) {
      try {
        inFlight.controller.abort();
      } catch {
        /* ignore abort errors */
      }
      inFlight = null;
    }
    cached = null;
    emit({ kind: emitKind, epoch, wallet: null });
  }

  function clear() {
    clearInternal("cleared");
  }

  function getCached(): Wallet | null {
    return cached?.wallet ?? null;
  }

  function getEpoch(): number {
    return epoch;
  }

  function fetchLatest(forceNew = false): Promise<Wallet> {
    if (!forceNew && inFlight && inFlight.epoch === epoch) {
      return inFlight.promise;
    }
    const reqEpoch = epoch;
    const reqId = ++latestRequestId;
    const controller = new AbortController();

    const promise = fetcher(controller.signal)
      .then(async (response) => {
        if (response.status === 401 || response.status === 403) {
          // Stale 401/403 from an earlier session MUST NOT wipe the newer active session.
          if (reqEpoch !== epoch || controller.signal.aborted) {
            throw new StaleWalletResponseError();
          }
          clearInternal("unauthorized");
          throw new WalletUnauthorizedError();
        }
        if (!response.ok) {
          if (reqEpoch !== epoch || controller.signal.aborted) {
            throw new StaleWalletResponseError();
          }
          throw new Error("wallet_fetch_failed");
        }
        const wallet = await response.json();
        if (
          reqEpoch !== epoch ||
          controller.signal.aborted ||
          reqId < latestAppliedRequestId
        ) {
          throw new StaleWalletResponseError();
        }
        latestAppliedRequestId = reqId;
        cached = { userId: wallet.userId, wallet, epoch: reqEpoch };
        emit({ kind: "updated", epoch: reqEpoch, wallet });
        return wallet;
      })
      .finally(() => {
        if (inFlight?.requestId === reqId) {
          inFlight = null;
        }
      });

    inFlight = { epoch: reqEpoch, requestId: reqId, controller, promise };
    return promise;
  }

  return { clear, getCached, getEpoch, fetchLatest, subscribe };
}

export const walletCache = createWalletCache((signal) =>
  fetch("/api/points", { cache: "no-store", signal }).then((response) => ({
    status: response.status,
    ok: response.ok,
    json: () => response.json() as Promise<Wallet>,
  })),
);
