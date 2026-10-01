/** A failed read keeps the last successful snapshot and its timestamp. */
export function calendarReadState<T>(previous: { data: T; loadedAt: number; error: string }, result: { ok: true; data: T } | { ok: false; error: string }, now: number) {
  return result.ok ? { data: result.data, loadedAt: now, error: "" } : { ...previous, error: result.error };
}
