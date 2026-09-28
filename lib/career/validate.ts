import { careerChangesSchema } from "./rows.ts";
import type { CareerChanges } from "./types.ts";

/** First reason a batch would be refused by the save action, or null when it is valid. */
export type ChangesProblem = { field: string; kind: "too_long" | "required" | "invalid"; max?: number };

// Runs the same validation as the server (lib/career/rows.ts), so a form can
// stay open and point at the field instead of saving something the server
// will refuse.
export function changesProblem(changes: CareerChanges): ChangesProblem | null {
  const parsed = careerChangesSchema.safeParse(changes);
  if (parsed.success) return null;
  const issue = parsed.error.issues[0];
  // e.g. ["experiences", 0, "description"] → "description"; skill names inside an experience → "name".
  const field = String([...issue.path].reverse().find((part) => typeof part === "string") ?? "");
  if (issue.code === "too_big") return { field, kind: "too_long", max: Number(issue.maximum) };
  if (issue.code === "too_small") return { field, kind: "required" };
  return { field, kind: "invalid" };
}
