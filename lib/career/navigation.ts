import {DIRECTORY_DISCOVERY_ENABLED} from "../discovery.ts";
export const WORKSPACE_VIEWS = ["support", "publication", "directory", "overview", "calendar", "profile", "experience", "education", "skills", "credentials", "hobbies", "create", "documents", "sharing", "exchanges", "points", "history", "cleanup", "settings"] as const;
export type WorkspaceView = typeof WORKSPACE_VIEWS[number];
export type WorkspaceStep = "offer" | "documents" | "review";
export type WorkspaceRoute = { view: WorkspaceView; step: WorkspaceStep; applicationId?: string; document?: "cv" | "letter" };
export function readWorkspaceRoute(search: string, defaultStep: WorkspaceStep): WorkspaceRoute {
  const params = new URLSearchParams(search);
  const requested = WORKSPACE_VIEWS.find(value => value === params.get("view")) ?? "overview";
  const view = !DIRECTORY_DISCOVERY_ENABLED && requested === "directory" ? "publication" : requested;
  const step = (["offer", "documents", "review"] as const).find(value => value === params.get("step")) ?? defaultStep;
  const id = params.get("dossier");
  return { view, step, ...(view === "create" && ["cv", "letter"].includes(params.get("document") ?? "") ? { document: params.get("document") as "cv" | "letter" } : {}), ...(view === "create" && id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? { applicationId: id } : {}) };
}
export function workspaceRouteUrl(href: string, route: WorkspaceRoute) {
  const url = new URL(href);
  if(route.view!=="support")for(const key of ["request","purpose","exchange"])url.searchParams.delete(key);
  if (route.view !== "exchanges") for (const key of ["id", "job", "cv"]) url.searchParams.delete(key);
  if (route.view === "overview") url.searchParams.delete("view"); else url.searchParams.set("view", route.view);
  if (route.view === "create") url.searchParams.set("step", route.step); else url.searchParams.delete("step");
  if (route.view === "create" && route.applicationId) url.searchParams.set("dossier", route.applicationId); else url.searchParams.delete("dossier");
  if (route.view === "create" && route.document) url.searchParams.set("document", route.document); else url.searchParams.delete("document");
  return url.pathname + url.search + url.hash;
}
