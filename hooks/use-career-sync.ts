"use client";

import { useEffect, useState } from "react";
import { INITIAL_SAVE_STATUS, SaveQueue, type Sender } from "@/lib/save-queue";

export type SyncState = "saved" | "saving" | "error";

// React wrapper around SaveQueue (lib/save-queue.ts): exposes its status and
// asks for confirmation before leaving the page while anything shown on screen
// is not saved, including changes the server rejected.
export function useCareerSync<T>(send: Sender<T>) {
  const [status, setStatus] = useState(INITIAL_SAVE_STATUS);
  const [queue] = useState(() => new SaveQueue<T>(send, setStatus));

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (queue.hasUnsaved) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [queue]);

  return {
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
