import { z } from "zod";
import { ACTIONS } from "@/lib/points/catalog";
import { checkOrigin, pointFailure, pointsDb, PointsError, pointsSession } from "@/lib/points/server";
import type { PointPack } from "@/lib/points/packs-shared";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

const packIdSchema = z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/);

const packFieldsSchema = z.object({
  id: packIdSchema,
  name_fr: z.string().trim().max(80).default(""),
  name_en: z.string().trim().max(80).default(""),
  tagline_fr: z.string().trim().max(120).default(""),
  tagline_en: z.string().trim().max(120).default(""),
  points: z.number().int().min(1).max(1_000_000),
  usd_cents: z.number().int().min(1).max(10_000_000),
  sort_order: z.number().int().min(0).max(10_000).default(100),
  featured: z.boolean().default(false),
  active: z.boolean().default(true),
  validity_days: z.number().int().min(1).max(3650).nullable().optional(),
  promo_type: z.enum(["none", "percent", "fixed_price", "bonus_points"]).default("none"),
  promo_percent: z.number().int().min(1).max(95).nullable().optional(),
  promo_usd_cents: z.number().int().min(1).max(10_000_000).nullable().optional(),
  promo_bonus_points: z.number().int().min(1).max(1_000_000).nullable().optional(),
  promo_label_fr: z.string().trim().max(60).default(""),
  promo_label_en: z.string().trim().max(60).default(""),
  promo_ends_at: z.string().trim().nullable().optional(),
});

const actionSchema = z.discriminatedUnion("action", [
  packFieldsSchema.extend({ action: z.literal("create") }),
  packFieldsSchema.extend({ action: z.literal("update") }),
  z.object({ action: z.literal("toggle_active"), id: packIdSchema, active: z.boolean() }),
  z.object({ action: z.literal("clear_promo"), id: packIdSchema }),
  z.object({ action: z.literal("delete"), id: packIdSchema }),
  z.object({
    action: z.literal("update_price"),
    pointAction: z.string().refine((v) => v in ACTIONS),
    points: z.number().int().min(0).max(100_000),
  }),
  z.object({
    action: z.literal("update_validity"),
    validity_days: z.number().int().min(1).max(3650),
    purchased_validity_days: z.number().int().min(1).max(3650).optional(),
  }),
]);

async function fetchCatalogSnapshot(): Promise<{
  packs: PointPack[];
  prices: Record<string, number>;
  validityDays: number;
  purchasedValidityDays: number;
}> {
  const db = pointsDb();
  const [packs, pricesRes, policyRes] = await Promise.all([
    fetchAllPacks(),
    db.from("points_prices").select("action,points"),
    db.from("points_policy").select("validity_days,purchased_validity_days").eq("id", true).maybeSingle(),
  ]);
  const prices: Record<string, number> = {};
  if (!pricesRes.error && Array.isArray(pricesRes.data)) {
    for (const row of pricesRes.data as Array<{ action: string; points: number }>) {
      prices[row.action] = row.points;
    }
  }
  let validityDays = 90;
  let purchasedValidityDays = 365;
  if (!policyRes.error && policyRes.data) {
    const row = policyRes.data as { validity_days?: number; purchased_validity_days?: number };
    if (typeof row.validity_days === "number") validityDays = row.validity_days;
    if (typeof row.purchased_validity_days === "number") purchasedValidityDays = row.purchased_validity_days;
  } else {
    const fallback = await db.from("points_policy").select("validity_days").eq("id", true).maybeSingle();
    if (!fallback.error && typeof fallback.data?.validity_days === "number") {
      validityDays = fallback.data.validity_days;
    }
  }
  return { packs, prices, validityDays, purchasedValidityDays };
}

async function fetchAllPacks(): Promise<PointPack[]> {
  const db = pointsDb();
  const res = await db
    .from("points_packs")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("points", { ascending: true });
  if (!res.error && Array.isArray(res.data)) {
    return res.data as PointPack[];
  }
  const fallback = await db
    .from("points_packs")
    .select("id,points,usd_cents,active")
    .order("points", { ascending: true });
  if (fallback.error) throw new PointsError("packs_unavailable", 503);
  return (fallback.data ?? []) as PointPack[];
}

function normalizePackRow(input: z.infer<typeof packFieldsSchema>) {
  let promoEndsAt: string | null = null;
  if (input.promo_ends_at && input.promo_ends_at.trim()) {
    const ms = Date.parse(input.promo_ends_at.trim());
    if (!Number.isFinite(ms)) throw new PointsError("invalid_promo_date", 400);
    promoEndsAt = new Date(ms).toISOString();
  }

  let promoPercent: number | null = null;
  let promoUsdCents: number | null = null;
  let promoBonusPoints: number | null = null;
  let promoLabelFr = input.promo_label_fr;
  let promoLabelEn = input.promo_label_en;

  if (input.promo_type === "percent") {
    if (typeof input.promo_percent !== "number" || input.promo_percent < 1 || input.promo_percent > 95) {
      throw new PointsError("invalid_promo_percent", 400);
    }
    promoPercent = input.promo_percent;
  } else if (input.promo_type === "fixed_price") {
    if (
      typeof input.promo_usd_cents !== "number" ||
      input.promo_usd_cents < 1 ||
      input.promo_usd_cents >= input.usd_cents
    ) {
      throw new PointsError("invalid_promo_price", 400);
    }
    promoUsdCents = input.promo_usd_cents;
  } else if (input.promo_type === "bonus_points") {
    if (
      typeof input.promo_bonus_points !== "number" ||
      !Number.isInteger(input.promo_bonus_points) ||
      input.promo_bonus_points < 1 ||
      input.promo_bonus_points > 1_000_000
    ) {
      throw new PointsError("invalid_promo_bonus", 400);
    }
    promoBonusPoints = input.promo_bonus_points;
  } else {
    promoLabelFr = "";
    promoLabelEn = "";
    promoEndsAt = null;
  }

  return {
    id: input.id,
    name_fr: input.name_fr,
    name_en: input.name_en,
    tagline_fr: input.tagline_fr,
    tagline_en: input.tagline_en,
    points: input.points,
    usd_cents: input.usd_cents,
    sort_order: input.sort_order,
    featured: input.featured,
    active: input.active,
    validity_days: input.validity_days ?? null,
    promo_type: input.promo_type,
    promo_percent: promoPercent,
    promo_usd_cents: promoUsdCents,
    promo_bonus_points: promoBonusPoints,
    promo_label_fr: promoLabelFr,
    promo_label_en: promoLabelEn,
    promo_ends_at: promoEndsAt,
  };
}

export async function GET() {
  try {
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const snapshot = await fetchCatalogSnapshot();
    return Response.json(snapshot, { headers });
  } catch (e) {
    return pointFailure(e);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const parsed = actionSchema.safeParse(await request.json());
    if (!parsed.success) throw new PointsError("invalid_request", 400);

    const db = pointsDb();
    const payload = parsed.data;

    if (payload.action === "create") {
      const row = normalizePackRow(payload);
      let { error } = await db.from("points_packs").insert(row);
      if (error && (error.code === "42703" || /validity_days/i.test(error.message ?? ""))) {
        const { validity_days: _omitted, ...rowWithoutValidity } = row;
        ({ error } = await db.from("points_packs").insert(rowWithoutValidity));
      }
      if (error) {
        if (error.code === "23505") throw new PointsError("pack_id_exists", 409);
        throw new PointsError("packs_unavailable", 503);
      }
    } else if (payload.action === "update") {
      const { id, ...rest } = normalizePackRow(payload);
      let { error } = await db.from("points_packs").update(rest).eq("id", id);
      if (error && (error.code === "42703" || /validity_days/i.test(error.message ?? ""))) {
        const { validity_days: _omitted, ...restWithoutValidity } = rest;
        ({ error } = await db.from("points_packs").update(restWithoutValidity).eq("id", id));
      }
      if (error) throw new PointsError("packs_unavailable", 503);
    } else if (payload.action === "toggle_active") {
      const { error } = await db
        .from("points_packs")
        .update({ active: payload.active })
        .eq("id", payload.id);
      if (error) throw new PointsError("packs_unavailable", 503);
    } else if (payload.action === "clear_promo") {
      let { error } = await db
        .from("points_packs")
        .update({
          promo_type: "none",
          promo_percent: null,
          promo_usd_cents: null,
          promo_bonus_points: null,
          promo_label_fr: "",
          promo_label_en: "",
          promo_ends_at: null,
        })
        .eq("id", payload.id);
      if (error && (error.code === "42703" || /promo_bonus_points/i.test(error.message ?? ""))) {
        ({ error } = await db
          .from("points_packs")
          .update({
            promo_type: "none",
            promo_percent: null,
            promo_usd_cents: null,
            promo_label_fr: "",
            promo_label_en: "",
            promo_ends_at: null,
          })
          .eq("id", payload.id));
      }
      if (error) throw new PointsError("packs_unavailable", 503);
    } else if (payload.action === "delete") {
      const { error } = await db.from("points_packs").delete().eq("id", payload.id);
      if (error) throw new PointsError("packs_unavailable", 503);
    } else if (payload.action === "update_price") {
      const { error } = await db
        .from("points_prices")
        .update({ points: payload.points })
        .eq("action", payload.pointAction);
      if (error) throw new PointsError("packs_unavailable", 503);
    } else if (payload.action === "update_validity") {
      const updateRow: Record<string, number> = { validity_days: payload.validity_days };
      if (payload.purchased_validity_days !== undefined) {
        updateRow.purchased_validity_days = payload.purchased_validity_days;
      }
      const { error } = await db
        .from("points_policy")
        .update(updateRow)
        .eq("id", true);
      if (error) {
        const fallback = await db
          .from("points_policy")
          .update({ validity_days: payload.validity_days })
          .eq("id", true);
        if (fallback.error) throw new PointsError("packs_unavailable", 503);
      }
    }

    const snapshot = await fetchCatalogSnapshot();
    return Response.json({ ok: true, ...snapshot }, { headers });
  } catch (e) {
    return pointFailure(e);
  }
}
