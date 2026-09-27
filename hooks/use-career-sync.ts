"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SaveResult } from "@/app/actions/career";

export type SyncState = "saved" | "saving" | "error";

type Sender<T> = (changes: T) => Promise<SaveResult>;

const NETWORK_ERROR: SaveResult = { ok: false, error: "Your changes could not be saved. Please try again.", retryable: true };

// Sends changes to the database one batch at a time, in order. A failed batch
// stays at the head of the queue and is retried with the next save or retry().
// Batches that can never succeed (invalid input) are dropped with an error.
// Debounced saves (typing) count as pending, and leaving the page with pending
// changes asks for confirmation.
export function useCareerSync<T>(send: Sender<T>) {
  const [state, setState] = useState<SyncState>("saved");
  const [error, setError] = useState("");
  const queue = useRef<T[]>([]);
  const running = useRef(false);
  const timers = useRef(new Map<string, { timer: number; changes: T }>());

  const flush = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setState("saving");
    while (queue.current.length) {
      const result = await send(queue.current[0]).catch(() => NETWORK_ERROR);
      if (!result.ok) {
        if (!result.retryable) queue.current.shift();
        setError(result.error);
        setState("error");
        running.current = false;
        return;
      }
      queue.current.shift();
    }
    running.current = false;
    setError("");
    setState(timers.current.size ? "saving" : "saved");
  }, [send]);

  const save = useCallback((changes: T) => {
    queue.current.push(changes);
    void flush();
  }, [flush]);

  /** Coalesces rapid changes under one key (e.g. the profile form) into one save. */
  const saveDebounced = useCallback((key: string, changes: T, delay = 700) => {
    const pending = timers.current.get(key);
    if (pending) window.clearTimeout(pending.timer);
    setState("saving");
    const timer = window.setTimeout(() => {
      timers.current.delete(key);
      save(changes);
    }, delay);
    timers.current.set(key, { timer, changes });
  }, [save]);

  const retry = useCallback(() => void flush(), [flush]);

  /** Cancels a debounced save that has not been sent yet. */
  const cancel = useCallback((key: string) => {
    const pending = timers.current.get(key);
    if (!pending) return;
    window.clearTimeout(pending.timer);
    timers.current.delete(key);
    if (!timers.current.size && !queue.current.length && !running.current) setState("saved");
  }, []);

  /** Drops everything not yet saved, e.g. after the whole workspace was cleared. */
  const reset = useCallback(() => {
    timers.current.forEach(({ timer }) => window.clearTimeout(timer));
    timers.current.clear();
    queue.current = [];
    setError("");
    setState("saved");
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (queue.current.length || timers.current.size) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  return { state, error, save, saveDebounced, retry, reset, cancel };
}
