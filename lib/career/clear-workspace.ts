import type { SaveResult } from "../save-queue.ts";

type QueueControl = { pause: () => Promise<void>; resume: () => void; reset: () => void };

/** Clear only after existing writes settle. Keep recoveries until server success. */
export async function clearAfterPendingSaves(queues: QueueControl[], clear: () => Promise<SaveResult>): Promise<SaveResult> {
  let cleared = false;
  try {
    await Promise.all(queues.map(queue => queue.pause()));
    const result = await clear();
    if (result.ok) {
      cleared = true;
      queues.forEach(queue => queue.reset());
    }
    return result;
  } catch {
    return { ok: false, error: "Your data could not be deleted. Please try again.", retryable: true };
  } finally {
    // After success, stay paused until the workspace reloads from the server.
    if (!cleared) queues.forEach(queue => queue.resume());
  }
}
