import { clearRecovery, RECOVERY_KEY_PREFIX } from "../recovery.ts";

export type LocalClearResult = {
  draftsCleared: boolean;
  voiceCleared: boolean;
  ok: boolean;
};

/**
 * Clears unsaved local drafts (localStorage) and interrupted voice recordings
 * (IndexedDB) for a single account (`ownerId`) without touching any other
 * account's local entries. Verifies removal and broadcasts to sibling tabs so
 * stale copies are not resurrected.
 */
export async function clearAccountLocalCopies(args: {
  ownerId: string;
  storage: Storage;
  clearVoice: (ownerId: string) => Promise<void>;
  broadcast?: () => void;
}): Promise<LocalClearResult> {
  const { ownerId, storage, clearVoice, broadcast } = args;
  if (!ownerId) return { draftsCleared: true, voiceCleared: true, ok: true };

  let draftsCleared = false;
  try {
    clearRecovery(storage, ownerId);
    // Verify no recovery entry for this owner remains in storage.
    let remainingForOwner = false;
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(RECOVERY_KEY_PREFIX)) continue;
      try {
        if (JSON.parse(storage.getItem(key) ?? "null")?.owner === ownerId) {
          remainingForOwner = true;
          break;
        }
      } catch {
        // Ignore corrupt/unrelated keys.
      }
    }
    draftsCleared = !remainingForOwner;
  } catch {
    draftsCleared = false;
  }

  let voiceCleared = false;
  try {
    await clearVoice(ownerId);
    voiceCleared = true;
  } catch {
    voiceCleared = false;
  }

  if (draftsCleared || voiceCleared) {
    try {
      broadcast?.();
    } catch {
      // Broadcast is best-effort.
    }
  }

  return { draftsCleared, voiceCleared, ok: draftsCleared && voiceCleared };
}
