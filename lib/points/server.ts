import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { accountAccess } from "@/lib/account-access";
import { createHash } from "node:crypto";
import { type PointAction } from "./catalog";
import { executePaidOperation, PointsError } from "./paid-operation";
import { budgetContext } from "@/lib/ai/budget-context";
import { notifyLowPointsBalance } from "@/lib/email-notifications";

export { PointsError };
export const pointsEnabled = () => process.env.POINTS_ENABLED === "true";
export function pointsDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new PointsError("points_unavailable");
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
export async function pointsSession() {
  const client = await createClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new PointsError("unauthorized", 401);
  if (await accountAccess(client) === "account") throw new PointsError("account_suspended",403);
  return { user: data.user, admin: data.user.app_metadata?.role === "admin" };
}
export function checkOrigin(request: Request) {
  if (!process.env.SITE_URL || request.headers.get("origin") !== new URL(process.env.SITE_URL).origin) throw new PointsError("forbidden", 403);
}
export const hashInput = (input: string | Uint8Array) => createHash("sha256").update(input).digest("hex");
export function pointFailure(error: unknown) {
  const e = error instanceof PointsError ? error : new PointsError("points_unavailable");
  return Response.json({ error: { code: e.code, message: e.code } }, { status: e.status, headers: { "Cache-Control": "no-store" } });
}
export async function wallet(userId: string, before?: number) {
  const { data, error } = await pointsDb().rpc("points_wallet", { p_user: userId, p_before: before ?? null });
  if (error) throw new PointsError("points_unavailable");
  return data;
}
export async function paidOperation<T>(args: {
  userId: string; request: Request; action: PointAction; inputHash: string; units?: number; run: () => Promise<T>;
}): Promise<T> {
  return executePaidOperation({
    ...args,
    enabled: pointsEnabled(),
    db: pointsDb,
    runInBudgetContext: (ctx, fn) => budgetContext.run(ctx, fn),
    onLowBalanceCheck: (userId) => {
      void notifyLowPointsBalance(userId);
    },
  });
}
