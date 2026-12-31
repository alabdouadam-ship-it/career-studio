"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { readWorkspaceRoute, workspaceRouteUrl, type WorkspaceRoute, type WorkspaceStep, type WorkspaceView } from "@/lib/career/navigation";

export function useWorkspaceNavigation(defaultStep: WorkspaceStep, defaultId: string, onRestore: (route: WorkspaceRoute, signal: AbortSignal) => Promise<boolean>, defaultDocument: "cv" | "letter" = "cv") {
  const [route, setRoute] = useState<WorkspaceRoute>({ view: "overview", step: defaultStep, applicationId: defaultId });
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState<false | "dialog" | "draft">(false);
  const restoreDossier = useEffectEvent(onRestore);
  const [restoring, setRestoring] = useState(true);
  const pendingRestore = useRef<AbortController | null>(null);
  const position = useRef(0);
  const acceptedUrl = useRef("");
  const compensating = useRef(false);
  const scrollByView = useRef<Record<string, number>>({});
  const navMode = useRef<"init" | "push" | "pop">("init");
  const currentViewRef = useRef<WorkspaceView>("overview");

  function scrollWorkspaceTo(top: number) {
    const run = () => {
      if (typeof window.scrollTo === "function") {
        window.scrollTo({ top, behavior: "auto" });
      }
      const main = document.querySelector?.(".main-content") as { scrollTo?: (opts: { top: number; behavior: string }) => void; scrollTop?: number } | null;
      if (main && typeof main.scrollTo === "function") {
        main.scrollTo({ top, behavior: "auto" });
      } else if (main && typeof main.scrollTop === "number") {
        main.scrollTop = top;
      }
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else run();
  }
  useEffect(() => {
    const initial = readWorkspaceRoute(window.location.search, defaultStep);
    position.current = window.history.state?.careerPosition ?? 0;
    acceptedUrl.current = workspaceRouteUrl(window.location.href, initial);
    window.history.replaceState({ ...window.history.state, careerPosition: position.current }, "", acceptedUrl.current);
    // Hydrate browser-only history after the server render, before enabling URL writes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoute(initial);
    let controller = new AbortController();
    pendingRestore.current = controller;
    const initialSignal = controller.signal;
    void restoreDossier(initial, initialSignal).then(ok => { if (initialSignal.aborted) return; setRoute(ok ? { ...initial, applicationId: initial.applicationId ?? defaultId } : { view: "documents", step: defaultStep }); setRestoring(false); setReady(true); });
    function restore(event: PopStateEvent) {
      const nextPosition = event.state?.careerPosition;
      // A rejected Back/Forward triggers another popstate while we restore the
      // accepted entry. That event must not ask the user a second time.
      if (compensating.current) {
        if (nextPosition === position.current) { compensating.current = false; return; }
        if (typeof nextPosition === "number") window.history.go(position.current - nextPosition);
        else { window.history.replaceState({...window.history.state,careerPosition:position.current},"",acceptedUrl.current); compensating.current=false; }
        return;
      }
      const dialogOpen = Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]'));
      if (dialogOpen || !window.dispatchEvent(new Event("workspace-before-navigate", {cancelable:true}))) {
        setBlocked(dialogOpen ? "dialog" : "draft");
        if (typeof nextPosition === "number" && nextPosition !== position.current) {
          compensating.current = true;
          window.history.go(position.current - nextPosition);
        } else window.history.replaceState({ ...window.history.state, careerPosition: position.current }, "", acceptedUrl.current);
        return;
      }
      position.current = typeof nextPosition === "number" ? nextPosition : 0;
      acceptedUrl.current = window.location.pathname + window.location.search + window.location.hash;
      setBlocked(false);
      navMode.current = "pop";
      const next = readWorkspaceRoute(window.location.search, defaultStep);
      setRestoring(true);
      controller.abort();
      controller = new AbortController();
      pendingRestore.current = controller;
      const signal = controller.signal;
      void restoreDossier(next, signal).then(ok => {
        if (signal.aborted) return;
        setRoute(ok ? next : { view: "documents", step: defaultStep });
        setRestoring(false);
      });
    }
    window.addEventListener("popstate", restore);
    return () => { controller.abort(); window.removeEventListener("popstate", restore); };
  }, [defaultStep, defaultId]);
  useEffect(() => {
    if (!ready || restoring || compensating.current) return;
    const url = workspaceRouteUrl(window.location.href, route);
    if (url !== window.location.pathname + window.location.search + window.location.hash) {
      position.current += 1;
      window.history.pushState({ ...window.history.state, careerPosition: position.current }, "", url);
    }
    acceptedUrl.current = url;
  }, [route, ready, restoring]);
  useEffect(() => {
    if (restoring) return;
    if (navMode.current === "push") {
      scrollWorkspaceTo(0);
    } else if (navMode.current === "pop") {
      const saved = scrollByView.current[route.view] ?? 0;
      scrollWorkspaceTo(saved);
    }
    currentViewRef.current = route.view;
    navMode.current = "init";
  }, [route.view, restoring]);
  useEffect(() => {
    if (blocked !== "dialog") return;
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) setBlocked(false);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [blocked]);
  return { document: route.document ?? defaultDocument, setDocument: (document: "cv" | "letter") => setRoute(previous => ({ ...previous, document })), view: route.view, step: route.step, blocked, restoring,
    setDossier: (applicationId: string) => setRoute(previous => ({ ...previous, applicationId })),
    setView: (view: WorkspaceView, commit?: () => void) => {
      if (compensating.current) return false;
      if (!window.dispatchEvent(new Event("workspace-before-navigate", {cancelable:true}))) return false;
      if (currentViewRef.current !== view) {
        scrollByView.current[currentViewRef.current] = typeof window.scrollY === "number" ? window.scrollY : 0;
        navMode.current = "push";
      }
      commit?.();
      pendingRestore.current?.abort();
      setReady(true);
      setRestoring(false);
      setBlocked(false);
      setRoute(previous => ({ ...previous, view }));
      return true;
    },
    setStep: (step: WorkspaceStep) => {
      setRoute(previous => ({ ...previous, step }));
      scrollWorkspaceTo(0);
    },
  };
}
