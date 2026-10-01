"use client";
import { useEffect, useRef, useState } from "react";
import { readWorkspaceRoute, workspaceRouteUrl, type WorkspaceRoute, type WorkspaceStep, type WorkspaceView } from "@/lib/career/navigation";

export function useWorkspaceNavigation(defaultStep: WorkspaceStep) {
  const [route, setRoute] = useState<WorkspaceRoute>({ view: "overview", step: defaultStep });
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const position = useRef(0);
  const acceptedUrl = useRef("");
  useEffect(() => {
    const initial = readWorkspaceRoute(window.location.search, defaultStep);
    position.current = window.history.state?.careerPosition ?? 0;
    acceptedUrl.current = workspaceRouteUrl(window.location.href, initial);
    window.history.replaceState({ ...window.history.state, careerPosition: position.current }, "", acceptedUrl.current);
    // Hydrate browser-only history after the server render, before enabling URL writes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoute(initial); setReady(true);
    function restore(event: PopStateEvent) {
      const nextPosition = event.state?.careerPosition;
      // Dialogs own their drafts and close confirmations. Keep them mounted until
      // the user closes/saves them, rather than bypassing their protections.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        setBlocked(true);
        if (typeof nextPosition === "number" && nextPosition !== position.current) window.history.go(position.current - nextPosition);
        else window.history.replaceState({ ...window.history.state, careerPosition: position.current }, "", acceptedUrl.current);
        return;
      }
      position.current = typeof nextPosition === "number" ? nextPosition : 0;
      acceptedUrl.current = window.location.pathname + window.location.search + window.location.hash;
      setBlocked(false);
      setRoute(previous => readWorkspaceRoute(window.location.search, previous.step));
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [defaultStep]);
  useEffect(() => {
    if (!ready) return;
    const url = workspaceRouteUrl(window.location.href, route);
    if (url !== window.location.pathname + window.location.search + window.location.hash) {
      position.current += 1;
      window.history.pushState({ ...window.history.state, careerPosition: position.current }, "", url);
    }
    acceptedUrl.current = url;
  }, [route, ready]);
  useEffect(() => {
    if (!blocked) return;
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) setBlocked(false);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [blocked]);
  return { view: route.view, step: route.step, blocked,
    setView: (view: WorkspaceView) => { setBlocked(false); setRoute(previous => ({ ...previous, view })); },
    setStep: (step: WorkspaceStep) => setRoute(previous => ({ ...previous, step })),
  };
}
