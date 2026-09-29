export type Recovery<T = unknown> = { id: string; owner: string; kind: string; updatedAt: number; data: T };
const PREFIX = "career-recovery-v1:";
const MAX_AGE = 7 * 24 * 3600000;
export function readRecovery<T>(storage: Storage, owner: string, kind: string): Recovery<T>[] {
  const found: Recovery<T>[] = [];
  for (const key of Object.keys(storage)) {
    if (!key.startsWith(PREFIX)) continue;
    try {
      const value = JSON.parse(storage.getItem(key) ?? "null") as Recovery<T>;
      if (!value || value.owner !== owner || value.kind !== kind) continue;
      if (Date.now() - value.updatedAt > MAX_AGE) { storage.removeItem(key); continue; }
      found.push(value);
    } catch { /* Ignore corrupt or unrelated browser data. */ }
  }
  return found.sort((a,b) => b.updatedAt - a.updatedAt);
}
export function writeRecovery<T>(storage: Storage, value: Recovery<T>) { storage.setItem(PREFIX + value.id, JSON.stringify(value)); }
export function removeRecovery(storage: Storage, id: string) { storage.removeItem(PREFIX + id); }
export function clearRecovery(storage: Storage, owner: string) {
  for (const key of Object.keys(storage)) {
    if (!key.startsWith(PREFIX)) continue;
    try { if (JSON.parse(storage.getItem(key) ?? "null")?.owner === owner) storage.removeItem(key); } catch { /* Invalid entry. */ }
  }
}
export const RECOVERY_MAX_AGE = MAX_AGE;
