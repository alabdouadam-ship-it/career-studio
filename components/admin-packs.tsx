"use client";

import { useEffect, useState } from "react";
import { Coins, Package, Pencil, Percent, Plus, Power, Tag, Trash2, X } from "lucide-react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import { actionLabel } from "@/lib/points/catalog";
import { PackCardBody, packCardClassName } from "@/components/pack-card-diff";
import {
  dollarsToCents,
  effectivePackPrice,
  effectivePackValidityDays,
  formatUsdCents,
  isPackPromoActive,
  packDisplayName,
  packPromoBadgeText,
  packPromoLabel,
  packTagline,
  slugifyPackId,
  type PackPromoType,
  type PointPack,
} from "@/lib/points/packs-shared";

type FormState = {
  id: string;
  nameFr: string;
  nameEn: string;
  taglineFr: string;
  taglineEn: string;
  points: string;
  priceUsd: string;
  sortOrder: string;
  validityDays: string;
  featured: boolean;
  active: boolean;
  promoType: PackPromoType;
  promoPercent: string;
  promoPriceUsd: string;
  promoBonusPoints: string;
  promoLabelFr: string;
  promoLabelEn: string;
  promoEndsAt: string;
};

const EMPTY_FORM: FormState = {
  id: "",
  nameFr: "",
  nameEn: "",
  taglineFr: "",
  taglineEn: "",
  points: "500",
  priceUsd: "10.00",
  sortOrder: "40",
  validityDays: "",
  featured: false,
  active: true,
  promoType: "none",
  promoPercent: "50",
  promoPriceUsd: "",
  promoBonusPoints: "50",
  promoLabelFr: "",
  promoLabelEn: "",
  promoEndsAt: "",
};

function toLocalDatetimeInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminPacks() {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const tr = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [tab, setTab] = useState<"packs" | "prices">("packs");
  const [packs, setPacks] = useState<PointPack[]>([]);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [validityDays, setValidityDays] = useState("90");
  const [purchasedValidityDays, setPurchasedValidityDays] = useState("365");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>({ ...EMPTY_FORM });

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/packs", { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return (await r.json()) as {
          packs?: PointPack[];
          prices?: Record<string, number>;
          validityDays?: number;
          purchasedValidityDays?: number;
        };
      })
      .then((json) => {
        if (!controller.signal.aborted) {
          setPacks(Array.isArray(json.packs) ? json.packs : []);
          if (json.prices) setPrices(json.prices);
          if (typeof json.validityDays === "number") setValidityDays(String(json.validityDays));
          if (typeof json.purchasedValidityDays === "number") {
            setPurchasedValidityDays(String(json.purchasedValidityDays));
          }
          setError("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(
            tr(
              "Impossible de charger les packs. Vérifiez que la migration points_packs_promos est appliquée.",
              "Unable to load packs. Check that the points_packs_promos migration is applied.",
            ),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [fr]);

  function startEdit(pack: PointPack) {
    setEditingId(pack.id);
    setForm({
      id: pack.id,
      nameFr: pack.name_fr ?? "",
      nameEn: pack.name_en ?? "",
      taglineFr: pack.tagline_fr ?? "",
      taglineEn: pack.tagline_en ?? "",
      points: String(pack.points),
      priceUsd: (pack.usd_cents / 100).toFixed(2),
      sortOrder: String(pack.sort_order ?? 100),
      validityDays: typeof pack.validity_days === "number" ? String(pack.validity_days) : "",
      featured: Boolean(pack.featured),
      active: Boolean(pack.active),
      promoType: pack.promo_type ?? "none",
      promoPercent: pack.promo_percent ? String(pack.promo_percent) : "50",
      promoPriceUsd: pack.promo_usd_cents ? (pack.promo_usd_cents / 100).toFixed(2) : "",
      promoBonusPoints: pack.promo_bonus_points ? String(pack.promo_bonus_points) : "50",
      promoLabelFr: pack.promo_label_fr ?? "",
      promoLabelEn: pack.promo_label_en ?? "",
      promoEndsAt: toLocalDatetimeInput(pack.promo_ends_at),
    });
    setError("");
    setNotice("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function resetForm() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
  }

  async function mutate(payload: Record<string, unknown>, okMessage: string): Promise<boolean> {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/admin/packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const err = (await r.json().catch(() => null)) as { error?: { code?: string } } | null;
        const code = err?.error?.code;
        if (code === "pack_id_exists") {
          setError(tr("Un pack avec cet identifiant existe déjà.", "A pack with this ID already exists."));
        } else if (code === "invalid_promo_price") {
          setError(
            tr(
              "Le prix promotionnel doit être strictement inférieur au prix normal.",
              "Promotional price must be strictly lower than the regular price.",
            ),
          );
        } else if (code === "invalid_promo_percent") {
          setError(tr("Le pourcentage de réduction doit être entre 1% et 95%.", "Discount percentage must be between 1% et 95%."));
        } else if (code === "invalid_promo_bonus") {
          setError(tr("Le nombre de points bonus doit être un entier positif.", "Bonus points must be a positive whole number."));
        } else {
          setError(tr("Enregistrement impossible. Vérifiez les champs et la migration SQL.", "Could not save. Check inputs and SQL migration."));
        }
        return false;
      }
      const json = (await r.json()) as {
        packs?: PointPack[];
        prices?: Record<string, number>;
        validityDays?: number;
        purchasedValidityDays?: number;
      };
      if (Array.isArray(json.packs)) setPacks(json.packs);
      if (json.prices) setPrices(json.prices);
      if (typeof json.validityDays === "number") setValidityDays(String(json.validityDays));
      if (typeof json.purchasedValidityDays === "number") {
        setPurchasedValidityDays(String(json.purchasedValidityDays));
      }
      setNotice(okMessage);
      return true;
    } catch {
      setError(tr("Erreur réseau.", "Network error."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const baseCents = dollarsToCents(form.priceUsd);
    const pointsNum = Number(form.points);
    const sortNum = Number(form.sortOrder || "100");
    const slug = editingId ?? slugifyPackId(form.id || form.nameEn || form.nameFr || `pack-${pointsNum}`);

    if (!slug || !/^[a-z0-9][a-z0-9_-]{1,39}$/.test(slug)) {
      setError(tr("Identifiant invalide (lettres minuscules, chiffres, tirets).", "Invalid pack ID (lowercase letters, digits, hyphens)."));
      return;
    }
    if (!Number.isInteger(pointsNum) || pointsNum < 1) {
      setError(tr("Le nombre de points doit être supérieur à 0.", "Points must be greater than 0."));
      return;
    }
    if (!baseCents) {
      setError(tr("Prix EUR invalide (ex. 5.00).", "Invalid EUR price (e.g. 5.00)."));
      return;
    }

    let promoPercent: number | null = null;
    let promoUsdCents: number | null = null;
    let promoBonusPoints: number | null = null;
    if (form.promoType === "percent") {
      const pct = Number(form.promoPercent);
      if (!Number.isInteger(pct) || pct < 1 || pct > 95) {
        setError(tr("Pourcentage invalide (1 à 95%).", "Invalid percentage (1 to 95%)."));
        return;
      }
      promoPercent = pct;
    } else if (form.promoType === "fixed_price") {
      const pCents = dollarsToCents(form.promoPriceUsd);
      if (!pCents || pCents >= baseCents) {
        setError(
          tr(
            "Le prix promo fixe doit être positif et inférieur au prix normal.",
            "Fixed promo price must be positive and lower than regular price.",
          ),
        );
        return;
      }
      promoUsdCents = pCents;
    } else if (form.promoType === "bonus_points") {
      const bonus = Number(form.promoBonusPoints);
      if (!Number.isInteger(bonus) || bonus < 1 || bonus > 1_000_000) {
        setError(tr("Points bonus invalides (entier supérieur à 0).", "Invalid bonus points (whole number > 0)."));
        return;
      }
      promoBonusPoints = bonus;
    }

    let customValidityDays: number | null = null;
    if (form.validityDays.trim()) {
      const v = Number(form.validityDays.trim());
      if (!Number.isInteger(v) || v < 1 || v > 3650) {
        setError(tr("Validité spécifique invalide (1 à 3650 jours).", "Invalid custom validity (1 to 3650 days)."));
        return;
      }
      customValidityDays = v;
    }

    const ok = await mutate(
      {
        action: editingId ? "update" : "create",
        id: slug,
        name_fr: form.nameFr,
        name_en: form.nameEn,
        tagline_fr: form.taglineFr,
        tagline_en: form.taglineEn,
        points: pointsNum,
        usd_cents: baseCents,
        sort_order: Number.isInteger(sortNum) ? Math.max(0, Math.min(10000, sortNum)) : 100,
        validity_days: customValidityDays,
        featured: form.featured,
        active: form.active,
        promo_type: form.promoType,
        promo_percent: promoPercent,
        promo_usd_cents: promoUsdCents,
        promo_bonus_points: promoBonusPoints,
        promo_label_fr: form.promoLabelFr,
        promo_label_en: form.promoLabelEn,
        promo_ends_at: form.promoEndsAt ? new Date(form.promoEndsAt).toISOString() : null,
      },
      editingId ? tr("Pack mis à jour.", "Pack updated.") : tr("Nouveau pack créé.", "New pack created."),
    );
    if (ok) resetForm();
  }

  // Live preview object
  const parsedPreviewValidity = form.validityDays.trim() ? Number(form.validityDays.trim()) : null;
  const previewPack: PointPack = {
    id: editingId ?? (slugifyPackId(form.id || "preview") || "preview"),
    name_fr: form.nameFr,
    name_en: form.nameEn,
    tagline_fr: form.taglineFr,
    tagline_en: form.taglineEn,
    points: Math.max(1, Number(form.points) || 200),
    validity_days:
      parsedPreviewValidity && Number.isInteger(parsedPreviewValidity) && parsedPreviewValidity >= 1 && parsedPreviewValidity <= 3650
        ? parsedPreviewValidity
        : null,
    usd_cents: dollarsToCents(form.priceUsd) ?? 500,
    active: form.active,
    featured: form.featured,
    promo_type: form.promoType,
    promo_percent: form.promoType === "percent" ? Number(form.promoPercent) || null : null,
    promo_usd_cents: form.promoType === "fixed_price" ? dollarsToCents(form.promoPriceUsd) : null,
    promo_bonus_points: form.promoType === "bonus_points" ? Number(form.promoBonusPoints) || null : null,
    promo_label_fr: form.promoLabelFr,
    promo_label_en: form.promoLabelEn,
    promo_ends_at: form.promoEndsAt ? new Date(form.promoEndsAt).toISOString() : null,
  };
  const previewPrice = effectivePackPrice(previewPack);

  return (
    <section className="registration-page">
      <header className="admin-page-header">
        <div>
          <span className="registration-eyebrow">{tr("TARIFICATION", "PRICING")}</span>
          <h1>{tr("Packs de points et promotions", "Point packs & promotions")}</h1>
          <p>
            {tr(
              "Créez de nouveaux packs, activez ou désactivez les offres existantes et appliquez une remise en pourcentage (%) ou un prix promotionnel fixe (€).",
              "Create new point packs, activate or deactivate existing ones, and apply percentage (%) or fixed promotional price (€) discounts.",
            )}
          </p>
        </div>
      </header>

      <div className="admin-action-row" role="tablist" style={{ marginBottom: 16 }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "packs"}
          className={`button ${tab === "packs" ? "button-primary" : "button-outline"}`}
          onClick={() => setTab("packs")}
        >
          <Package size={16} aria-hidden="true" />
          {tr("Packs et promotions", "Packs & promotions")} ({packs.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "prices"}
          className={`button ${tab === "prices" ? "button-primary" : "button-outline"}`}
          onClick={() => setTab("prices")}
        >
          <Coins size={16} aria-hidden="true" />
          {tr("Tarifs des actions IA & validité", "AI action prices & validity")}
        </button>
      </div>

      {error && <p role="alert" style={{ marginBottom: 12 }}>{error}</p>}
      {notice && <p role="status" style={{ marginBottom: 12 }}>{notice}</p>}
      {loading && <p role="status">{tr("Chargement…", "Loading…")}</p>}

      {tab === "prices" && (
        <div style={{ display: "grid", gap: 16 }}>
          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              void mutate(
                {
                  action: "update_validity",
                  validity_days: Number(validityDays),
                  purchased_validity_days: Number(purchasedValidityDays),
                },
                tr("Durées de validité mises à jour.", "Point validity durations updated."),
              );
            }}
          >
            <h2>{tr("Validité des lots de points", "Point lot validity")}</h2>
            <p>
              {tr(
                "S’applique uniquement aux futurs lots attribués (gratuits) ou achetés (packs).",
                "Applies only to newly granted (free) or purchased (pack) lots.",
              )}
            </p>
            <div className="admin-action-row" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 16, marginTop: 14 }}>
              <label className="form-field" style={{ maxWidth: 260, margin: 0 }}>
                <span>{tr("Points gratuits / bienvenue (jours)", "Free / welcome points (days)")}</span>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  required
                  value={validityDays}
                  onChange={(e) => setValidityDays(e.target.value)}
                />
              </label>
              <label className="form-field" style={{ maxWidth: 240, margin: 0 }}>
                <span>{tr("Packs achetés (jours)", "Purchased packs (days)")}</span>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  required
                  value={purchasedValidityDays}
                  onChange={(e) => setPurchasedValidityDays(e.target.value)}
                />
              </label>
              <button className="button button-primary" style={{ height: 44 }} disabled={busy}>
                {tr("Enregistrer", "Save")}
              </button>
            </div>
          </form>

          <section className="panel">
            {(() => {
              const fullCycleCost =
                (prices.analyze_job ?? 10) +
                (prices.rewrite_cv ?? 10) +
                (prices.generate_letter ?? 10);
              const groups: Array<{
                title: string;
                note?: string;
                items: Array<{ key: string; hint?: string }>;
              }> = [
                {
                  title: tr("Coût d’une candidature", "Application deliverables"),
                  note: tr(
                    `Candidature complète : ${fullCycleCost} pts (analyse + CV + lettre)`,
                    `Complete application: ${fullCycleCost} pts (analysis + CV + letter)`,
                  ),
                  items: [
                    { key: "analyze_job" },
                    { key: "rewrite_cv" },
                    { key: "generate_letter" },
                  ],
                },
                {
                  title: tr("Services d’entretien (indépendants)", "Interview services (independent)"),
                  items: [
                    { key: "prepare_interview" },
                    { key: "interview_report" },
                  ],
                },
                {
                  title: tr("Profil & audio (quotas gratuits puis tarif)", "Profile & voice (free quotas, then rate)"),
                  items: [
                    {
                      key: "extract_profile",
                      hint: tr("3/jour · 15/mois gratuits, puis ce tarif", "3/day · 15/month free, then this price"),
                    },
                    {
                      key: "structure_experience",
                      hint: tr("30/mois gratuits, puis ce tarif", "30/month free, then this price"),
                    },
                    {
                      key: "review_experience",
                      hint: tr("30/mois gratuits, puis ce tarif", "30/month free, then this price"),
                    },
                    {
                      key: "regenerate_experience",
                      hint: tr("3 essais gratuits, puis ce tarif", "3 free retries, then this price"),
                    },
                    {
                      key: "transcribe",
                      hint: tr("2 h offertes + 5 min / 10 pts (300 min max), puis ce tarif / min", "2 h free + 5 min / 10 pts (300 min max), then this price / min"),
                    },
                    {
                      key: "contextualize_transcript",
                      hint: tr("Gratuit (limite équitable 200/mois)", "Free (200/month fair-use cap)"),
                    },
                  ],
                },
              ];

              return (
                <>
                  <h2>{tr("Coût en points par action IA", "Point cost per AI action")}</h2>
                  <p>
                    {tr(
                      "Les modifications s’appliquent aux prochaines opérations IA. Les actions recruteurs ne sont pas actives actuellement.",
                      "Changes apply to upcoming AI operations. Recruiter actions are currently inactive.",
                    )}
                  </p>
                  <div style={{ display: "grid", gap: 18, marginTop: 14 }}>
                    {groups.map((group) => (
                      <div key={group.title}>
                        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 6 }}>
                          <h3 style={{ margin: 0, fontSize: "0.98rem" }}>{group.title}</h3>
                          {group.note && <span className="admin-badge ai">{group.note}</span>}
                        </div>
                        <ul className="registration-list">
                          {group.items.map(({ key: actionKey, hint }) => (
                            <li key={actionKey}>
                              <div className="registration-person" style={{ flex: 1 }}>
                                <strong>{actionLabel(actionKey, locale)}</strong>
                                <small>
                                  <code>{actionKey}</code>
                                  {hint ? ` · ${hint}` : ""}
                                </small>
                              </div>
                              <form
                                style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const val = Number(new FormData(e.currentTarget).get("points"));
                                  void mutate(
                                    { action: "update_price", pointAction: actionKey, points: val },
                                    tr("Tarif mis à jour.", "Price updated."),
                                  );
                                }}
                              >
                                <input
                                  name="points"
                                  type="number"
                                  min={0}
                                  max={100000}
                                  required
                                  defaultValue={prices[actionKey] ?? 0}
                                  key={`${actionKey}-${prices[actionKey] ?? 0}`}
                                  style={{ width: 92 }}
                                  aria-label={actionLabel(actionKey, locale)}
                                />
                                <button className="button button-outline" disabled={busy}>
                                  {tr("Enregistrer", "Save")}
                                </button>
                              </form>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </>
              );
            })()}
          </section>
        </div>
      )}

      {tab === "packs" && <>
      <form className="panel" onSubmit={handleSubmit} style={{ marginBottom: 18 }}>
        <div className="registration-directory-heading" style={{ marginBottom: 10 }}>
          <h2 style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            {editingId ? <Pencil size={17} aria-hidden="true" /> : <Plus size={17} aria-hidden="true" />}
            {editingId
              ? tr(`Modifier le pack « ${editingId} »`, `Edit pack “${editingId}”`)
              : tr("Créer un nouveau pack", "Create a new pack")}
          </h2>
          {editingId && (
            <button type="button" className="button button-outline" onClick={resetForm}>
              <X size={14} aria-hidden="true" />
              {tr("Annuler la modification", "Cancel edit")}
            </button>
          )}
        </div>

        <div className="admin-meter-grid">
          <label className="form-field">
            <span>{tr("Identifiant (slug)", "Pack ID (slug)")}</span>
            <input
              type="text"
              disabled={Boolean(editingId)}
              maxLength={40}
              value={form.id}
              onChange={(e) => setForm((f) => ({ ...f, id: e.target.value }))}
              placeholder="ex. boost-2000"
            />
          </label>
          <label className="form-field">
            <span>{tr("Nom (FR)", "Name (FR)")}</span>
            <input
              type="text"
              maxLength={80}
              value={form.nameFr}
              onChange={(e) => setForm((f) => ({ ...f, nameFr: e.target.value }))}
              placeholder="ex. Pack Pro"
            />
          </label>
          <label className="form-field">
            <span>{tr("Nom (EN)", "Name (EN)")}</span>
            <input
              type="text"
              maxLength={80}
              value={form.nameEn}
              onChange={(e) => setForm((f) => ({ ...f, nameEn: e.target.value }))}
              placeholder="e.g. Pro Pack"
            />
          </label>
          <label className="form-field">
            <span>{tr("Slogan / description courte (FR, optionnel)", "Tagline / short subtitle (FR, optional)")}</span>
            <input
              type="text"
              maxLength={120}
              value={form.taglineFr}
              onChange={(e) => setForm((f) => ({ ...f, taglineFr: e.target.value }))}
              placeholder="ex. Idéal pour une recherche active."
            />
          </label>
          <label className="form-field">
            <span>{tr("Slogan / description courte (EN, optionnel)", "Tagline / short subtitle (EN, optional)")}</span>
            <input
              type="text"
              maxLength={120}
              value={form.taglineEn}
              onChange={(e) => setForm((f) => ({ ...f, taglineEn: e.target.value }))}
              placeholder="e.g. Ideal for an active job search."
            />
          </label>
          <label className="form-field">
            <span>{tr("Nombre de points *", "Points *")}</span>
            <input
              type="number"
              min={1}
              max={1000000}
              required
              value={form.points}
              onChange={(e) => setForm((f) => ({ ...f, points: e.target.value }))}
            />
          </label>
          <label className="form-field">
            <span>{tr("Prix normal (EUR €) *", "Regular price (EUR €) *")}</span>
            <input
              type="text"
              inputMode="decimal"
              required
              value={form.priceUsd}
              onChange={(e) => setForm((f) => ({ ...f, priceUsd: e.target.value }))}
              placeholder="5.00"
            />
          </label>
          <label className="form-field">
            <span>{tr("Ordre d’affichage", "Sort order")}</span>
            <input
              type="number"
              min={0}
              max={10000}
              value={form.sortOrder}
              onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))}
            />
          </label>
          <label className="form-field">
            <span>{tr("Validité spécifique (jours, optionnel)", "Custom validity (days, optional)")}</span>
            <input
              type="number"
              min={1}
              max={3650}
              value={form.validityDays}
              onChange={(e) => setForm((f) => ({ ...f, validityDays: e.target.value }))}
              placeholder={tr(`Par défaut : ${purchasedValidityDays} j`, `Default: ${purchasedValidityDays} d`)}
            />
          </label>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 18, marginTop: 12 }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
            />
            <span>{tr("Actif (visible aux utilisateurs)", "Active (visible to users)")}</span>
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={form.featured}
              onChange={(e) => setForm((f) => ({ ...f, featured: e.target.checked }))}
            />
            <span>{tr("Mettre en avant (badge Recommandé)", "Highlight (Recommended badge)")}</span>
          </label>
        </div>

        <div style={{ borderTop: "1px solid var(--border)", marginTop: 14, paddingTop: 14 }}>
          <h3 style={{ margin: "0 0 10px", display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Percent size={16} aria-hidden="true" />
            {tr("Promotion sur ce pack (optionnel)", "Pack promotion (optional)")}
          </h3>
          <div className="admin-meter-grid">
            <label className="form-field">
              <span>{tr("Type de promotion", "Promo type")}</span>
              <select
                value={form.promoType}
                onChange={(e) => setForm((f) => ({ ...f, promoType: e.target.value as PackPromoType }))}
              >
                <option value="none">{tr("Aucune promotion", "No promotion")}</option>
                <option value="percent">{tr("Réduction en pourcentage (%)", "Percentage discount (%)")}</option>
                <option value="fixed_price">{tr("Nouveau prix fixe (€)", "Fixed promotional price (€)")}</option>
                <option value="bonus_points">{tr("Points gratuits bonus (+pts)", "Free bonus points (+pts)")}</option>
              </select>
            </label>

            {form.promoType === "percent" && (
              <label className="form-field">
                <span>{tr("Pourcentage de remise (1–95%)", "Discount percent (1–95%)")}</span>
                <input
                  type="number"
                  min={1}
                  max={95}
                  required
                  value={form.promoPercent}
                  onChange={(e) => setForm((f) => ({ ...f, promoPercent: e.target.value }))}
                  placeholder="50"
                />
              </label>
            )}

            {form.promoType === "fixed_price" && (
              <label className="form-field">
                <span>{tr("Prix promotionnel (EUR €)", "Promotional price (EUR €)")}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={form.promoPriceUsd}
                  onChange={(e) => setForm((f) => ({ ...f, promoPriceUsd: e.target.value }))}
                  placeholder="2.00"
                />
              </label>
            )}

            {form.promoType === "bonus_points" && (
              <div className="form-field" style={{ display: "grid", gap: 6 }}>
                <label style={{ display: "grid", gap: 4 }}>
                  <span>{tr("Points gratuits offerts *", "Free bonus points *")}</span>
                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    required
                    value={form.promoBonusPoints}
                    onChange={(e) => setForm((f) => ({ ...f, promoBonusPoints: e.target.value }))}
                    placeholder="100"
                  />
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {[25, 50, 100, 500, 1100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="button button-outline small-button"
                      onClick={() => setForm((f) => ({ ...f, promoBonusPoints: String(preset) }))}
                    >
                      +{preset}
                    </button>
                  ))}
                </div>
                {previewPrice.hasBonusPoints && (
                  <small style={{ color: "var(--primary)", fontWeight: 600 }}>
                    {previewPrice.basePoints} → {previewPrice.totalPoints} points (+{previewPrice.bonusPoints}{" "}
                    {tr("offerts", "free")} · +{previewPrice.bonusPercent}%)
                  </small>
                )}
              </div>
            )}

            {form.promoType !== "none" && (
              <>
                <label className="form-field">
                  <span>{tr("Badge promo (FR, optionnel)", "Promo label (FR, optional)")}</span>
                  <input
                    type="text"
                    maxLength={60}
                    value={form.promoLabelFr}
                    onChange={(e) => setForm((f) => ({ ...f, promoLabelFr: e.target.value }))}
                    placeholder="Offre de lancement"
                  />
                </label>
                <label className="form-field">
                  <span>{tr("Badge promo (EN, optionnel)", "Promo label (EN, optional)")}</span>
                  <input
                    type="text"
                    maxLength={60}
                    value={form.promoLabelEn}
                    onChange={(e) => setForm((f) => ({ ...f, promoLabelEn: e.target.value }))}
                    placeholder="Launch deal"
                  />
                </label>
                <label className="form-field">
                  <span>{tr("Fin automatique de la promo (optionnel)", "Promo expiration (optional)")}</span>
                  <input
                    type="datetime-local"
                    value={form.promoEndsAt}
                    onChange={(e) => setForm((f) => ({ ...f, promoEndsAt: e.target.value }))}
                  />
                </label>
              </>
            )}
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <small style={{ display: "block", marginBottom: 6, opacity: 0.75 }}>
            {tr("Aperçu de la carte utilisateur", "User card preview")}
          </small>
          <article className={packCardClassName(Boolean(previewPack.featured), previewPrice)} style={{ maxWidth: 340 }}>
            <PackCardBody
              pack={previewPack}
              pricing={previewPrice}
              locale={locale}
              fullCycleCost={(prices.analyze_job ?? 10) + (prices.rewrite_cv ?? 10) + (prices.generate_letter ?? 10)}
              isFeatured={Boolean(previewPack.featured)}
            />
            <p className="points-pack-validity" style={{ marginTop: 8 }}>
              {tr(
                `Valable ${effectivePackValidityDays(previewPack, Number(purchasedValidityDays) || 365)} jours`,
                `Valid ${effectivePackValidityDays(previewPack, Number(purchasedValidityDays) || 365)} days`,
              )}
            </p>
          </article>
        </div>

        <div className="admin-action-row" style={{ marginTop: 14 }}>
          <button className="button button-primary" disabled={busy}>
            <Package size={16} aria-hidden="true" />
            {editingId ? tr("Enregistrer les modifications", "Save changes") : tr("Créer le pack", "Create pack")}
          </button>
        </div>
      </form>

      <section className="panel">
        <h2>
          {tr("Tous les packs configurés", "All configured packs")} ({packs.length})
        </h2>
        {!packs.length ? (
          <p style={{ opacity: 0.75, marginTop: 8 }}>
            {tr("Aucun pack configuré.", "No packs configured yet.")}
          </p>
        ) : (
          <ul className="registration-list" style={{ marginTop: 12 }}>
            {packs.map((pack) => {
              const pricing = effectivePackPrice(pack);
              const promoConfigured = (pack.promo_type ?? "none") !== "none";
              const promoLive = isPackPromoActive(pack);
              const label = packPromoLabel(pack, locale);
              return (
                <li key={pack.id} style={{ alignItems: "flex-start" }}>
                  <div className="registration-person" style={{ flex: 1 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 4 }}>
                      <span className={`admin-badge ${pack.active ? "active" : "account"}`}>
                        {pack.active ? tr("Actif", "Active") : tr("Inactif", "Inactive")}
                      </span>
                      {pack.featured && <span className="admin-badge ai">{tr("Recommandé", "Recommended")}</span>}
                      {promoLive && (
                        <span className={pricing.hasBonusPoints ? "points-pack-bonus-badge" : "points-pack-promo-badge"}>
                          {packPromoBadgeText(pricing, label, locale)}
                        </span>
                      )}
                      {promoConfigured && !promoLive && (
                        <span className="admin-badge">{tr("Promo expirée", "Promo expired")}</span>
                      )}
                      {typeof pack.validity_days === "number" && (
                        <span className="admin-badge">
                          {tr(`Validité : ${pack.validity_days} j`, `Validity: ${pack.validity_days} d`)}
                        </span>
                      )}
                    </div>
                    <strong>
                      {packDisplayName(pack, locale)} —{" "}
                      {pricing.hasBonusPoints ? (
                        <>
                          <span className="points-pack-old-points">{pricing.basePoints}</span> →{" "}
                          <span className="points-pack-new-points">{pricing.totalPoints} points</span>{" "}
                          <span className="points-pack-delta-pill">
                            +{pricing.bonusPoints} {tr("offerts", "free")}
                          </span>
                        </>
                      ) : (
                        `${pack.points} points`
                      )}
                    </strong>
                    {packTagline(pack, locale) && (
                      <small style={{ display: "block", opacity: 0.85 }}>{packTagline(pack, locale)}</small>
                    )}
                    <small>
                      ID: <code>{pack.id}</code> · {tr("Ordre", "Order")}: {pack.sort_order ?? 100} ·{" "}
                      {pricing.hasPriceDiscount ? (
                        <>
                          <span style={{ textDecoration: "line-through", opacity: 0.65 }}>
                            {formatUsdCents(pricing.baseCents, locale)}
                          </span>{" "}
                          → <strong>{formatUsdCents(pricing.finalCents, locale)}</strong>
                        </>
                      ) : (
                        <strong>{formatUsdCents(pricing.baseCents, locale)}</strong>
                      )}
                      {pack.promo_ends_at
                        ? ` · ${tr("Fin promo", "Promo ends")}: ${new Date(pack.promo_ends_at).toLocaleString(fr ? "fr-FR" : "en-US")}`
                        : ""}
                    </small>
                  </div>
                  <div className="admin-action-row" style={{ marginTop: 0, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="button button-outline"
                      disabled={busy}
                      onClick={() => startEdit(pack)}
                    >
                      <Pencil size={14} aria-hidden="true" />
                      {tr("Modifier / Promo", "Edit / Promo")}
                    </button>
                    <button
                      type="button"
                      className="button button-outline"
                      disabled={busy}
                      onClick={() =>
                        void mutate(
                          { action: "toggle_active", id: pack.id, active: !pack.active },
                          pack.active ? tr("Pack désactivé.", "Pack deactivated.") : tr("Pack activé.", "Pack activated."),
                        )
                      }
                    >
                      <Power size={14} aria-hidden="true" />
                      {pack.active ? tr("Désactiver", "Deactivate") : tr("Activer", "Activate")}
                    </button>
                    {promoConfigured && (
                      <button
                        type="button"
                        className="button button-outline"
                        disabled={busy}
                        onClick={() =>
                          void mutate(
                            { action: "clear_promo", id: pack.id },
                            tr("Promotion retirée.", "Promotion removed."),
                          )
                        }
                      >
                        <Tag size={14} aria-hidden="true" />
                        {tr("Retirer promo", "Remove promo")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="button button-danger-outline"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          await confirm({
                            title: tr("Supprimer ce pack ?", "Delete this pack?"),
                            subject: `${packDisplayName(pack, locale)} (${pack.points} points)`,
                            description: tr(
                              "Le pack sera définitivement supprimé du catalogue. Les points déjà achetés par les membres ne sont pas affectés.",
                              "This pack will be permanently removed from the catalog. Points already purchased by members are unaffected.",
                            ),
                            action: tr("Supprimer", "Delete"),
                            destructive: true,
                          })
                        ) {
                          if (editingId === pack.id) resetForm();
                          await mutate(
                            { action: "delete", id: pack.id },
                            tr("Pack supprimé.", "Pack deleted."),
                          );
                        }
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      {tr("Supprimer", "Delete")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      </>}

      {confirmation}
    </section>
  );
}
