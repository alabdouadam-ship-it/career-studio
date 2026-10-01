export const WORKSPACE_VIEWS = ["overview", "calendar", "profile", "experience", "education", "skills", "credentials", "hobbies", "create", "documents", "history", "cleanup", "settings"] as const;
export type WorkspaceView = typeof WORKSPACE_VIEWS[number];
export type WorkspaceStep = "offer" | "documents" | "review";
export type WorkspaceRoute = { view: WorkspaceView; step: WorkspaceStep };
export function readWorkspaceRoute(search: string, defaultStep: WorkspaceStep): WorkspaceRoute {
  const params = new URLSearchParams(search);
  const view = WORKSPACE_VIEWS.find(value => value === params.get("view")) ?? "overview";
  const step = (["offer", "documents", "review"] as const).find(value => value === params.get("step")) ?? defaultStep;
  return { view, step };
}
export function workspaceRouteUrl(href: string, route: WorkspaceRoute) {
  const url = new URL(href);
  if (route.view === "overview") url.searchParams.delete("view"); else url.searchParams.set("view", route.view);
  if (route.view === "create") url.searchParams.set("step", route.step); else url.searchParams.delete("step");
  return url.pathname + url.search + url.hash;
}
