// Dependency injection keeps destructive calls testable without any real account.
export type PurgeBackend = {
 claim(id: string): Promise<{ completed?: boolean; busy?: boolean; claim?: string }>;
 deleteUser(id: string): Promise<void>;
 completed(id: string): Promise<boolean>;
 fail(id: string, claim: string): Promise<void>;
 expire(): Promise<number>;
};
export async function runPurge(enabled: boolean, ids: string[], backend: PurgeBackend) {
 if (!enabled) return { mode: "disabled", expired: 0, results: [] };
 const expired = await backend.expire();
 const results: { id: string; state: string }[] = [];
 for (const id of [...new Set(ids)].slice(0, 10)) {
  let claim: string | undefined;
  try {
   const job = await backend.claim(id); claim = job.claim;
   if (job.completed || job.busy) { results.push({ id, state: job.completed ? "completed" : "busy" }); continue; }
   if (!claim) throw Error("Missing claim");
   await backend.deleteUser(id);
   if (!await backend.completed(id)) throw Error("Unconfirmed completion");
   results.push({ id, state: "completed" });
  } catch {
   // A timeout may follow a successful Auth deletion. Never overwrite completion.
   let done = false;
   try { done = await backend.completed(id); } catch { /* retry will reconcile */ }
   if (!done && claim) { try { await backend.fail(id, claim); } catch { /* lease permits retry */ } }
   results.push({ id, state: done ? "completed" : "failed" });
  }
 }
 return { mode: "enabled", expired, results };
}
