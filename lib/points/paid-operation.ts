import { ACTIONS, type PointAction } from "./catalog.ts";

export class PointsError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 503) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export type PointsRpcDb = {
  rpc: (
    fn: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

const RESERVE_ERROR_MAP: Record<string, string> = {
  P0002: "points_running",
  P0003: "points_price_changed",
  P0004: "points_insufficient",
  P0005: "points_result_deleted",
  P0006: "points_fair_use_limit",
};

/**
 * Pure server-side points reservation, execution, and commit/release helper
 * shared by `lib/points/server.ts` (`/api/ai`) and server-layer integration tests.
 */
export async function executePaidOperation<T>(args: {
  userId: string;
  request: Request;
  action: PointAction;
  inputHash: string;
  units?: number;
  enabled: boolean;
  db: () => PointsRpcDb;
  run: () => Promise<T>;
  runInBudgetContext?: (ctx: { userId: string; operationId?: string }, fn: () => Promise<T>) => Promise<T>;
  onLowBalanceCheck?: (userId: string) => void;
}): Promise<T> {
  const invoke = (ctx: { userId: string; operationId?: string }) =>
    args.runInBudgetContext ? args.runInBudgetContext(ctx, args.run) : args.run();

  if (!args.enabled) return invoke({ userId: args.userId });

  const id = args.request.headers.get("x-points-operation");
  const rawPrice = args.request.headers.get("x-points-price");
  if (
    !id ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
    rawPrice === null ||
    !/^\d+$/.test(rawPrice)
  ) {
    throw new PointsError("points_confirmation_required", 400);
  }
  if (!(args.action in ACTIONS)) throw new PointsError("forbidden", 403);

  const db = args.db();
  const reserveParams: Record<string, unknown> = {
    p_user: args.userId,
    p_id: id,
    p_action: args.action,
    p_hash: args.inputHash,
    p_price: Number(rawPrice),
  };
  if (typeof args.units === "number" && args.units !== 1) {
    reserveParams.p_units = args.units;
  }
  const { data, error } = await db.rpc("points_reserve", reserveParams);
  if (error) {
    const mapped = RESERVE_ERROR_MAP[error.code ?? ""] ?? "points_unavailable";
    throw new PointsError(mapped, mapped === "points_fair_use_limit" ? 429 : 409);
  }

  const reserve = data as { state?: string; claim?: string; result?: T };
  if (reserve.state === "succeeded") return reserve.result as T;

  let result: T;
  try {
    result = await invoke({ userId: args.userId, operationId: id });
  } catch (failure) {
    await db.rpc("points_finish", {
      p_user: args.userId,
      p_id: id,
      p_claim: reserve.claim,
      p_success: false,
    });
    throw failure;
  }

  // Store the usable result and finalize its charge atomically. Never release a
  // reservation after an ambiguous commit response: retry retrieves the result.
  const finished = await db.rpc("points_finish", {
    p_user: args.userId,
    p_id: id,
    p_claim: reserve.claim,
    p_success: true,
    p_result: result,
  });
  if (finished.error) throw new PointsError("points_recovery_pending");
  args.onLowBalanceCheck?.(args.userId);
  return result;
}
