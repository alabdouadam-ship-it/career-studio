export const LICENCE_CATEGORIES = ["B", "B (boîte automatique)", "A", "C", "D"] as const;
export function licenceSelections(value: string) {
  if (/^(oui|yes)$/i.test(value.trim())) return [];
  return [...new Set(value.split(/[,;/]+/).map(v=>v.trim()).filter(Boolean))];
}
export function toggleLicenceCategory(value: string, category: string) {
  const selected = licenceSelections(value);
  if (selected.includes(category)) return selected.filter(v=>v!==category).join(", ") || "Oui";
  const incompatible = category === "B" ? "B (boîte automatique)" : category === "B (boîte automatique)" ? "B" : null;
  return [...selected.filter(v=>v!==incompatible), category].join(", ");
}
