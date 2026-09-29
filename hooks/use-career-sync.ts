"use client";

import { useEffect, useState } from "react";
import { INITIAL_SAVE_STATUS, SaveQueue, type Sender, type SaveEntry } from "@/lib/save-queue";
import { readRecovery, writeRecovery, removeRecovery, type Recovery } from "@/lib/recovery";

export type SyncState = "saved" | "saving" | "error";

// React wrapper around SaveQueue (lib/save-queue.ts): exposes its status and
// asks for confirmation before leaving the page while anything shown on screen
// is not saved, including changes the server rejected.
export function useCareerSync<T>(send: Sender<T>, owner = "", kind = "") {
  const [status, setStatus] = useState(INITIAL_SAVE_STATUS);
  const [queue] = useState(() => new SaveQueue<T>(send, setStatus));
  const [recovery, setRecovery] = useState<Recovery<SaveEntry<T>[]>[]>([]);
  const [recoveryError, setRecoveryError] = useState(false);
  useEffect(() => {
    if (!owner || !kind) return;
    const id = crypto.randomUUID();
    // Read after the effect, not during it (react-hooks/set-state-in-effect).
    queueMicrotask(() => {
      try { setRecovery(readRecovery<SaveEntry<T>[]>(localStorage, owner, kind)); }
      catch { setRecoveryError(true); }
    });
    queue.setJournal(entries => {
      try {
        if (entries.length) writeRecovery(localStorage, { id, owner, kind, updatedAt: Date.now(), data: entries });
        else removeRecovery(localStorage, id);
        setRecoveryError(false);
      } catch { setRecoveryError(true); }
    });
    return () => queue.setJournal(null);
  }, [queue, owner, kind]);

  function dismissRecovery(id: string) {
    try { removeRecovery(localStorage, id); setRecovery(list => list.filter(item => item.id !== id)); }
    catch { setRecoveryError(true); }
  }

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (queue.hasUnsaved) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [queue]);

  return {
    recovery, recoveryError, dismissRecovery,
    ...status,
    rejectedCount: status.rejected.length,
    save: queue.save,
    saveDebounced: queue.saveDebounced,
    retry: queue.retry,
    reset: queue.reset,
    cancel: queue.cancel,
    discardRejected: queue.discardRejected,
  };
}
