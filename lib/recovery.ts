// Temporary copy, in this browser, of work not saved yet (pending saves,
// voice recordings), so a forced close or a crash does not lose it. Entries
// belong to one account (owner), expire after seven days, and are removed as
// soon as the work is saved, resumed, or discarded.
export type Recovery<T = unknown> = { id: string; owner: string; kind: string; updatedAt: number; data: T };
const PREFIX = "career-recovery-v1:";
export const RECOVERY_KEY_PREFIX = PREFIX;
export const RECOVERY_SYNC_CHANNEL = "career-recovery-sync";
const LOCK_PREFIX = "career-recovery-live:";
const MAX_AGE = 7 * 24 * 3600000;

/** Notifies other open tabs of this origin that local recovery entries changed. */
export function broadcastRecoveryChanged() {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(RECOVERY_SYNC_CHANNEL);
      ch.postMessage("changed");
      ch.close();
    }
  } catch { /* ignore */ }
}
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

// A page that is still open holds a lock named after its recovery entry, so
// another tab does not offer to "recover" work that is not interrupted. The
// browser releases the lock when the page closes or crashes.
type Locks = { request: (name: string, run: () => Promise<void>) => Promise<unknown>; query?: () => Promise<{ held?: Array<{ name?: string }> }> };
const locks = (): Locks | undefined =>
  typeof navigator === "undefined" ? undefined : (navigator as Navigator & { locks?: Locks }).locks;

/** Marks a recovery entry as belonging to this open page; call the result to release it. */
export function holdRecoveryLock(id: string): () => void {
  const api = locks();
  if (!api) return () => {};
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  void api.request(LOCK_PREFIX + id, () => held).catch(() => undefined);
  return () => release();
}

/** Ids of recovery entries that belong to a page still open (in any tab). Empty when unknown. */
export async function liveRecoveryIds(): Promise<Set<string>> {
  const api = locks();
  if (!api?.query) return new Set();
  try {
    const state = await api.query();
    return new Set((state.held ?? []).map((lock) => lock.name ?? "").filter((name) => name.startsWith(LOCK_PREFIX)).map((name) => name.slice(LOCK_PREFIX.length)));
  } catch { return new Set(); }
}
