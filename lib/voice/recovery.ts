import { liveRecoveryIds, RECOVERY_MAX_AGE, type Recovery } from "../recovery.ts";
import type { Application } from "../career/applications.ts";
import type { VoiceExperience } from "../ai/schemas.ts";

export type VoiceRecovery = {
  transcript: string; originalTranscript: string; questions: string[];
  proposal: VoiceExperience | null; chosen: string[]; keepTranscript: boolean;
  target?: { application: Application; field: "cv" | "letter" };
  audio: { blob: Blob; type: string; seconds: number; fileName: string; origin: "recording" | "file"; transcribed: boolean } | null;
};
export type VoiceRecoveryRecord = Recovery<VoiceRecovery>;
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("career-audio-recovery-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("drafts", mode), request = run(tx.objectStore("drafts"));
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onabort = tx.onerror = () => { db.close(); reject(tx.error ?? new Error("Local recovery unavailable")); };
  });
}
// Serialize calls, including deletes, so a slow write cannot resurrect a discarded draft.
let pending: Promise<unknown> = Promise.resolve();
const suspendedOwners = new Set<string>();
export const VOICE_RECOVERY_STOP = "career:stop-voice-recovery";
export function suspendVoiceRecovery(owner: string) {
  suspendedOwners.add(owner);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(VOICE_RECOVERY_STOP, { detail: owner }));
}
export function resumeVoiceRecovery(owner: string) { suspendedOwners.delete(owner); }
function ordered<T>(run: () => Promise<T>): Promise<T> {
  const result = pending.then(run, run); pending = result.catch(() => undefined); return result;
}
export function saveVoiceRecovery(value: VoiceRecoveryRecord) {
  return ordered(async () => {
    if (!suspendedOwners.has(value.owner)) await transaction("readwrite", store => store.put(value));
  });
}
export function deleteVoiceRecovery(id: string) { return ordered(() => transaction("readwrite", store => store.delete(id))); }
/** Interrupted voice work of this account: excludes copies of windows still open in another tab. */
export async function listVoiceRecovery(owner: string): Promise<VoiceRecoveryRecord[]> {
  const records = await ordered(() => transaction<VoiceRecoveryRecord[]>("readonly", store => store.getAll()));
  const live = await liveRecoveryIds();
  const own = records.filter(record => record.owner === owner && !live.has(record.id));
  for (const record of own.filter(r => Date.now() - r.updatedAt > RECOVERY_MAX_AGE)) await deleteVoiceRecovery(record.id);
  return own.filter(r => Date.now() - r.updatedAt <= RECOVERY_MAX_AGE).sort((a,b) => b.updatedAt - a.updatedAt);
}
export async function clearVoiceRecovery(owner: string) {
  suspendVoiceRecovery(owner);
  // Explicit account cleanup also removes drafts whose editor is still open.
  const records = await ordered(() => transaction<VoiceRecoveryRecord[]>("readonly", store => store.getAll()));
  for (const record of records.filter(record => record.owner === owner)) await deleteVoiceRecovery(record.id);
}
