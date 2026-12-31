// Ordered save queue behind the workspace's autosave.
//
// Changes are sent one batch at a time, in order.
// - A batch that fails for a temporary reason (network, server) stays at the
//   head of the queue and is resent on the next save or retry().
// - A batch the server rejects for good (invalid input, a database rule) cannot
//   succeed if resent. It is kept aside as "rejected" with the record it belongs
//   to, later batches are still sent, and the status stays in error: the screen
//   shows an edit that is not in the database, so a later unrelated save must
//   never hide that. The rejection is cleared when the same record is saved (or
//   deleted) successfully, or when the user reloads the saved data.

export type SaveResult = { ok: true } | { ok: false; error: string; retryable: boolean };
export type Sender<T> = (changes: T) => Promise<SaveResult>;

/** What a batch saves: key identifies the record (e.g. "experiences:<id>"), label names it for the user. */
export type SaveMeta = { key?: string; label?: string; supersede?: boolean };
export type RejectedChange = { key: string; label: string; reason: string };

export type SaveStatus = {
  state: "saved" | "saving" | "error";
  /** Message to show; the rejected message while any change was rejected. */
  error: string;
  /** A temporary failure is waiting: retry() resends it. */
  retryable: boolean;
  /** Changes the server refused; they are shown on screen but not saved. */
  rejected: RejectedChange[];
};

export const REJECTED_MESSAGE = "Some changes were rejected and are not saved. Reload to see your saved data.";
const NETWORK_ERROR: SaveResult = { ok: false, error: "Your changes could not be saved. Please try again.", retryable: true };

export const INITIAL_SAVE_STATUS: SaveStatus = { state: "saved", error: "", retryable: false, rejected: [] };

export type SaveEntry<T> = { changes: T; meta: SaveMeta };
type Entry<T> = SaveEntry<T>;

export type SaveQueueOptions = {
  /** Automatically retry temporary failures with exponential backoff. Default false to keep bare unit queues deterministic. */
  autoRetry?: boolean;
  retryBaseDelayMs?: number;
  retryMaxDelayMs?: number;
  maxAutoRetries?: number;
  jitterRatio?: number;
};

export class SaveQueue<T> {
  private queue: Entry<T>[] = [];
  private rejectedChanges: RejectedChange[] = [];
  private timers = new Map<string, { timer: ReturnType<typeof setTimeout>; entry: Entry<T> }>();
  private current: Promise<void> | null = null;
  private paused = false;
  private retryError = "";
  private readonly send: Sender<T>;
  private readonly onStatus: (status: SaveStatus) => void;
  private readonly autoRetry: boolean;
  private readonly retryBaseDelayMs: number;
  private readonly retryMaxDelayMs: number;
  private readonly maxAutoRetries: number;
  private readonly jitterRatio: number;
  private retryAttempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private anonymous = 0;
  private rejectedEntries = new Map<string, Entry<T>>();
  private journal: ((entries: Entry<T>[]) => void) | null = null;
  setJournal(journal: ((entries: Entry<T>[]) => void) | null) { this.journal = journal; }
  get recoverable(): Entry<T>[] {
    return [...this.rejectedEntries.values(), ...this.queue, ...Array.from(this.timers.values(), value => value.entry)];
  }

  constructor(send: Sender<T>, onStatus: (status: SaveStatus) => void = () => {}, options: SaveQueueOptions = {}) {
    this.send = send;
    this.onStatus = onStatus;
    this.autoRetry = options.autoRetry ?? false;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 2000;
    this.retryMaxDelayMs = options.retryMaxDelayMs ?? 30000;
    this.maxAutoRetries = options.maxAutoRetries ?? 5;
    this.jitterRatio = options.jitterRatio ?? 0.2;
  }

  private clearRetryTimer() {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private scheduleAutoRetry() {
    if (
      !this.autoRetry ||
      this.paused ||
      this.retryTimer !== null ||
      this.retryAttempt >= this.maxAutoRetries ||
      this.queue.length === 0
    ) {
      return;
    }
    const raw = Math.min(this.retryMaxDelayMs, this.retryBaseDelayMs * Math.pow(2, this.retryAttempt));
    const jitter = this.jitterRatio > 0 ? raw * this.jitterRatio * (Math.random() * 2 - 1) : 0;
    const delay = Math.max(10, Math.round(raw + jitter));
    this.retryAttempt += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.paused && this.queue.length > 0) void this.flush();
    }, delay);
  }

  get status(): SaveStatus {
    const busy = this.current !== null || this.queue.length > 0 || this.timers.size > 0;
    const rejected = [...this.rejectedChanges];
    return {
      state: this.retryError || rejected.length ? "error" : busy ? "saving" : "saved",
      error: rejected.length ? REJECTED_MESSAGE : this.retryError,
      retryable: Boolean(this.retryError),
      rejected,
    };
  }

  /** True when leaving the page would lose something shown on screen. */
  get hasUnsaved() {
    return this.queue.length > 0 || this.timers.size > 0 || this.rejectedChanges.length > 0;
  }

  private enqueue(entry: Entry<T>) {
    if (entry.meta.supersede && entry.meta.key) {
      const targetKey = entry.meta.key;
      if (this.current === null) {
        const droppedHead = this.queue[0]?.meta.key === targetKey;
        this.queue = this.queue.filter((item) => item.meta.key !== targetKey);
        if (droppedHead || this.queue.length === 0) this.retryError = "";
      } else if (this.queue.length > 1) {
        this.queue = [this.queue[0], ...this.queue.slice(1).filter((item) => item.meta.key !== targetKey)];
      }
    }
    this.queue.push(entry);
  }

  save = (changes: T, meta: SaveMeta = {}) => {
    this.enqueue({ changes, meta });
    // Journal immediately, even when another request is still in flight.
    this.emit();
    void this.flush();
  };

  /** Coalesces rapid changes under one key (e.g. typing in the profile form) into one save. */
  saveDebounced = (key: string, changes: T, options: { delay?: number; label?: string; supersede?: boolean } = {}) => {
    const pending = this.timers.get(key);
    if (pending) clearTimeout(pending.timer);
    const entry = { changes, meta: { key, label: options.label, supersede: options.supersede } };
    const timer = setTimeout(() => {
      this.timers.delete(key);
      this.enqueue(entry);
      this.emit();
      void this.flush();
    }, options.delay ?? 700);
    this.timers.set(key, { timer, entry });
    this.emit();
  };

  /** Cancels a debounced save that has not been sent yet. */
  cancel = (key: string) => {
    const pending = this.timers.get(key);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.timers.delete(key);
    this.emit();
  };

  /** Drops pending timers, idle queued saves, and rejected entries for a specific key. */
  dropKey = (key: string) => {
    const pending = this.timers.get(key);
    if (pending) {
      clearTimeout(pending.timer);
      this.timers.delete(key);
    }
    if (this.current === null) {
      const droppedHead = this.queue[0]?.meta.key === key;
      this.queue = this.queue.filter((item) => item.meta.key !== key);
      if (droppedHead || this.queue.length === 0) {
        this.retryError = "";
        this.clearRetryTimer();
        this.retryAttempt = 0;
      }
    } else if (this.queue.length > 1) {
      this.queue = [this.queue[0], ...this.queue.slice(1).filter((item) => item.meta.key !== key)];
    }
    this.rejectedEntries.delete(key);
    this.rejectedChanges = this.rejectedChanges.filter((item) => item.key !== key);
    this.emit();
  };

  /** Resends a change that failed for a temporary reason. */
  retry = () => {
    this.clearRetryTimer();
    this.retryAttempt = 0;
    void this.flush();
  };

  /** Stop dispatching, retain all pending work, and wait for the active request. */
  pause = (): Promise<void> => {
    this.paused = true;
    this.clearRetryTimer();
    return this.current ?? Promise.resolve();
  };

  resume = () => {
    this.paused = false;
    this.retryAttempt = 0;
    void this.flush();
  };

  /** Stops all pending timers without discarding state (for unmount cleanup). */
  dispose = () => {
    this.clearRetryTimer();
    this.timers.forEach(({ timer }) => clearTimeout(timer));
    this.timers.clear();
  };

  /** Forgets rejected changes, before reloading the saved data. */
  discardRejected = () => {
    this.rejectedChanges = [];
    this.rejectedEntries.clear();
    this.emit();
  };

  /** Drops everything not yet saved, e.g. after the whole workspace was cleared. */
  reset = () => {
    this.clearRetryTimer();
    this.retryAttempt = 0;
    this.timers.forEach(({ timer }) => clearTimeout(timer));
    this.timers.clear();
    this.queue = [];
    this.rejectedChanges = [];
    this.rejectedEntries.clear();
    this.retryError = "";
    this.emit();
  };

  /** Sends everything queued; resolves when the queue is idle or stopped by a temporary failure. */
  flush = (): Promise<void> => {
    if (this.paused) return this.current ?? Promise.resolve();
    if (!this.current) {
      this.current = this.run().finally(() => {
        this.current = null;
        this.emit();
      });
    }
    return this.current;
  };

  private async run() {
    this.clearRetryTimer();
    this.retryError = "";
    this.emit();
    while (this.queue.length && !this.paused) {
      const entry = this.queue[0];
      const result = await this.send(entry.changes).catch(() => NETWORK_ERROR);
      // reset() may have removed this entry while its request was in flight.
      // Keep requests serialized, but never apply its result to the new queue
      // (even when the next entry has the same record key).
      if (this.queue[0] !== entry) continue;
      if (result.ok) {
        this.queue.shift();
        this.retryAttempt = 0;
        // A newer version of the same record is saved: its earlier rejection no longer applies.
        if (entry.meta.key) this.rejectedChanges = this.rejectedChanges.filter((item) => item.key !== entry.meta.key);
        if (entry.meta.key) this.rejectedEntries.delete(entry.meta.key);
      } else if (result.retryable) {
        this.retryError = result.error;
        this.scheduleAutoRetry();
        return;
      } else {
        // Resending cannot succeed: keep it visible and continue with later changes.
        this.queue.shift();
        const key = entry.meta.key ?? `change:${++this.anonymous}`;
        this.rejectedEntries.set(key, entry);
        this.rejectedChanges = [
          ...this.rejectedChanges.filter((item) => item.key !== key),
          { key, label: entry.meta.label ?? "", reason: result.error },
        ];
      }
      this.emit();
    }
  }

  private emit() {
    this.journal?.(this.recoverable);
    this.onStatus(this.status);
  }
}
