"use client";

import { useEffect, useRef, useState } from "react";
import { INITIAL_SAVE_STATUS, SaveQueue, type Sender, type SaveEntry } from "@/lib/save-queue";
import {
  RECOVERY_KEY_PREFIX,
  RECOVERY_SYNC_CHANNEL,
  broadcastRecoveryChanged,
  holdRecoveryLock,
  liveRecoveryIds,
  readRecovery,
  writeRecovery,
  removeRecovery,
  type Recovery,
} from "@/lib/recovery";

export type SyncState = "saved" | "saving" | "error";

// React wrapper around SaveQueue (lib/save-queue.ts): exposes its status and
// asks for confirmation before leaving the page while anything shown on screen
// is not saved, including changes the server rejected.
export function useCareerSync<T>(send: Sender<T>, owner = "", kind = "") {
  const [status, setStatus] = useState(INITIAL_SAVE_STATUS);
  const [queue] = useState(() => new SaveQueue<T>(send, setStatus, { autoRetry: true }));
  const [recovery, setRecovery] = useState<Recovery<SaveEntry<T>[]>[]>([]);
  const [recoveryError, setRecoveryError] = useState(false);
  const journalHealthy = useRef(false);
  // Everything not saved yet is copied to this browser (owner and kind given),
  // so a forced close does not lose it. Copies left by closed pages are offered
  // back; copies of pages still open in another tab are not.
  useEffect(() => {
    if (!owner || !kind) return;
    const id = crypto.randomUUID();
    const release = holdRecoveryLock(id);
    let active = true;
    let hadJournal = false;
    const refreshRecovery = () => {
      void liveRecoveryIds().then((live) => {
        if (!active) return;
        try {
          setRecovery(
            readRecovery<SaveEntry<T>[]>(localStorage, owner, kind).filter(
              (item) => item.id !== id && !live.has(item.id) && Array.isArray(item.data) && item.data.length > 0,
            ),
          );
        } catch {
          setRecoveryError(true);
        }
      });
    };
    refreshRecovery();
    const onVisibility = () => {
      if (document.visibilityState === "visible") refreshRecovery();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(RECOVERY_KEY_PREFIX)) refreshRecovery();
    };
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(RECOVERY_SYNC_CHANNEL);
        channel.onmessage = refreshRecovery;
      }
    } catch { channel = null; }
    window.addEventListener("focus", refreshRecovery);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("storage", onStorage);
    queue.setJournal(entries => {
      try {
        if (entries.length) {
          writeRecovery(localStorage, { id, owner, kind, updatedAt: Date.now(), data: entries });
          hadJournal = true;
          broadcastRecoveryChanged();
        } else {
          removeRecovery(localStorage, id);
          if (hadJournal) {
            hadJournal = false;
            broadcastRecoveryChanged();
          }
        }
        journalHealthy.current = true;
        setRecoveryError(false);
      } catch { journalHealthy.current = false; setRecoveryError(true); }
    });
    return () => {
      active = false;
      queue.setJournal(null);
      window.removeEventListener("focus", refreshRecovery);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("storage", onStorage);
      channel?.close();
      release();
    };
  }, [queue, owner, kind]);

  function dismissRecovery(id: string) {
    try {
      removeRecovery(localStorage, id);
      setRecovery(list => list.filter(item => item.id !== id));
      broadcastRecoveryChanged();
    } catch { setRecoveryError(true); }
  }

  /** Read first; retain the original until its replacement has been journaled. */
  function takeRecovery(id: string) {
    const found = recovery.find((item) => item.id === id);
    return found?.data ?? [];
  }

  function completeRecovery(id: string) {
    if (journalHealthy.current) dismissRecovery(id);
  }

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (queue.hasUnsaved) event.preventDefault();
    };
    const retryIfNeeded = () => {
      if (queue.status.retryable) queue.retry();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") retryIfNeeded();
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("online", retryIfNeeded);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("online", retryIfNeeded);
      document.removeEventListener("visibilitychange", onVisible);
      queue.dispose();
    };
  }, [queue]);

  return {
    recovery, recoveryError, dismissRecovery, takeRecovery, completeRecovery,
    ...status,
    rejectedCount: status.rejected.length,
    save: queue.save,
    saveDebounced: queue.saveDebounced,
    retry: queue.retry,
    reset: queue.reset,
    pause: queue.pause,
    resume: queue.resume,
    cancel: queue.cancel,
    dropKey: queue.dropKey,
    discardRejected: queue.discardRejected,
  };
}
