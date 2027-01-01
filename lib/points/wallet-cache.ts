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

/**
 * Epoch-fenced, abort-aware wallet cache so a slow response from a previous
 * session (User A) or an older request can NEVER overwrite the cache after
 * `clear()` or after a newer response (User B) has landed.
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

  function clear() {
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
          if (reqEpoch === epoch) clear();
          throw new Error("wallet_unauthorized");
        }
        if (!response.ok) {
          throw new Error("wallet_fetch_failed");
        }
        const wallet = await response.json();
        // Fence: discard any response from a cleared/previous epoch, aborted controller,
        // or superseded request so stale User A data can NEVER overwrite User B.
        if (
          reqEpoch !== epoch ||
          controller.signal.aborted ||
          reqId < latestAppliedRequestId
        ) {
          throw new StaleWalletResponseError();
        }
        latestAppliedRequestId = reqId;
        cached = { userId: wallet.userId, wallet, epoch: reqEpoch };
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

  return { clear, getCached, getEpoch, fetchLatest };
}

export const walletCache = createWalletCache((signal) =>
  fetch("/api/points", { cache: "no-store", signal }).then((response) => ({
    status: response.status,
    ok: response.ok,
    json: () => response.json() as Promise<Wallet>,
  })),
);
