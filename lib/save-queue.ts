// Ordered save queue behind the workspace's autosave.
//
// Changes are sent one batch at a time, in order.
// - A batch that fails for a temporary reason (network, server) stays at the
//   head of the queue and is resent on the next save or retry().
// - A batch the server rejects for good (invalid input, a database rule) cannot
//   succeed if resent. It is kept aside as "rejected", later batches are still
//   sent, and the status stays in error until the user reloads the saved data:
//   the screen shows an edit that is not in the database, so a later successful
//   save must never hide that.

export type SaveResult = { ok: true } | { ok: false; error: string; retryable: boolean };
export type Sender<T> = (changes: T) => Promise<SaveResult>;

export type SaveStatus = {
  state: "saved" | "saving" | "error";
  /** Message to show; the rejected message while any change was rejected. */
  error: string;
  /** A temporary failure is waiting: retry() resends it. */
  retryable: boolean;
  /** Changes the server refused; they are shown on screen but not saved. */
  rejected: number;
  /** Why the most recent change was refused. */
  rejectedReason: string;
};

export const REJECTED_MESSAGE = "Some changes were rejected and are not saved. Reload to see your saved data.";
const NETWORK_ERROR: SaveResult = { ok: false, error: "Your changes could not be saved. Please try again.", retryable: true };

export const INITIAL_SAVE_STATUS: SaveStatus = { state: "saved", error: "", retryable: false, rejected: 0, rejectedReason: "" };

export class SaveQueue<T> {
  private queue: T[] = [];
  private rejectedChanges: Array<{ changes: T; error: string }> = [];
  private timers = new Map<string, { timer: ReturnType<typeof setTimeout>; changes: T }>();
  private current: Promise<void> | null = null;
  private retryError = "";
  private readonly send: Sender<T>;
  private readonly onStatus: (status: SaveStatus) => void;

  constructor(send: Sender<T>, onStatus: (status: SaveStatus) => void = () => {}) {
    this.send = send;
    this.onStatus = onStatus;
  }

  get status(): SaveStatus {
    const rejected = this.rejectedChanges.length;
    const busy = this.current !== null || this.queue.length > 0 || this.timers.size > 0;
    return {
      state: this.retryError || rejected ? "error" : busy ? "saving" : "saved",
      error: rejected ? REJECTED_MESSAGE : this.retryError,
      retryable: Boolean(this.retryError),
      rejected,
      rejectedReason: this.rejectedChanges.at(-1)?.error ?? "",
    };
  }

  /** True when leaving the page would lose something shown on screen. */
  get hasUnsaved() {
    return this.queue.length > 0 || this.timers.size > 0 || this.rejectedChanges.length > 0;
  }

  save = (changes: T) => {
    this.queue.push(changes);
    void this.flush();
  };

  /** Coalesces rapid changes under one key (e.g. typing in the profile form) into one save. */
  saveDebounced = (key: string, changes: T, delay = 700) => {
    const pending = this.timers.get(key);
    if (pending) clearTimeout(pending.timer);
    const timer = setTimeout(() => {
      this.timers.delete(key);
      this.save(changes);
    }, delay);
    this.timers.set(key, { timer, changes });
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

  /** Resends a change that failed for a temporary reason. */
  retry = () => {
    void this.flush();
  };

  /** Forgets rejected changes, before reloading the saved data. */
  discardRejected = () => {
    this.rejectedChanges = [];
    this.emit();
  };

  /** Drops everything not yet saved, e.g. after the whole workspace was cleared. */
  reset = () => {
    this.timers.forEach(({ timer }) => clearTimeout(timer));
    this.timers.clear();
    this.queue = [];
    this.rejectedChanges = [];
    this.retryError = "";
    this.emit();
  };

  /** Sends everything queued; resolves when the queue is idle or stopped by a temporary failure. */
  flush = (): Promise<void> => {
    if (!this.current) {
      this.current = this.run().finally(() => {
        this.current = null;
        this.emit();
      });
    }
    return this.current;
  };

  private async run() {
    this.retryError = "";
    this.emit();
    while (this.queue.length) {
      const result = await this.send(this.queue[0]).catch(() => NETWORK_ERROR);
      if (result.ok) {
        this.queue.shift();
      } else if (result.retryable) {
        this.retryError = result.error;
        return;
      } else {
        // Resending cannot succeed: keep it visible and continue with later changes.
        this.rejectedChanges.push({ changes: this.queue.shift() as T, error: result.error });
        this.emit();
      }
    }
  }

  private emit() {
    this.onStatus(this.status);
  }
}
