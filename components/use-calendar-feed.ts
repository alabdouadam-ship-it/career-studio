"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readCalendar } from "@/app/actions/calendar";
import type { CalendarData } from "@/lib/calendar/types";
import { calendarReadState } from "@/lib/calendar/feed";

const EMPTY: CalendarData = { entries: [], invitations: [], bookings: [] };
/** Returning to the tab refreshes at most this often. */
const MIN_REFRESH_MS = 15000;
/** While the calendar is on screen and the tab visible, it also refreshes this often. */
const LIVE_REFRESH_MS = 60000;

// The owner's calendar, loaded once for the whole workspace (so the menu can
// show what needs attention) and refreshed when the owner comes back to the
// tab or window. Bookings made on the public page then appear without a
// manual refresh.
export function useCalendarFeed(live: boolean) {
  const [{ data, error, loadedAt }, setSnapshot] = useState({ data: EMPTY, error: "", loadedAt: 0 });
  const [loaded, setLoaded] = useState(false);
  const running = useRef<Promise<void> | null>(null);
  const last = useRef(0);

  const reload = useCallback(async () => {
    if (running.current) return running.current;
    const task = (async () => {
      try {
        const result = await readCalendar();
        setSnapshot(previous => calendarReadState(previous, result, Date.now()));
      } catch {
        setSnapshot(previous => calendarReadState(previous, { ok: false, error: "The calendar could not be refreshed. Please try again." }, Date.now()));
      } finally {
        last.current = Date.now();
        setLoaded(true);
        running.current = null;
      }
    })();
    running.current = task;
    return task;
  }, []);

  useEffect(() => {
    void reload();
    const refresh = () => {
      if (document.visibilityState === "visible" && Date.now() - last.current >= MIN_REFRESH_MS) void reload();
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [reload]);

  // Opening the calendar shows fresh data; while it stays open, it keeps up.
  useEffect(() => {
    if (!live) return;
    if (Date.now() - last.current >= MIN_REFRESH_MS) void reload();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, LIVE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [live, reload]);

  return { data, loaded, error, loadedAt, reload };
}

export type CalendarFeed = ReturnType<typeof useCalendarFeed>;

// Last recruiter activity the owner has seen, per account, in this browser.
const SEEN_EVENT = "career-studio:calendar-seen";
const seenKey = (account: string) => "career-studio:calendar-seen:" + account;

export function useCalendarSeen(account: string) {
  const subscribe = useCallback((notify: () => void) => {
    window.addEventListener("storage", notify);
    window.addEventListener(SEEN_EVENT, notify);
    return () => {
      window.removeEventListener("storage", notify);
      window.removeEventListener(SEEN_EVENT, notify);
    };
  }, []);
  // null on the server and before hydration; "" when nothing was recorded yet.
  const seen = useSyncExternalStore(subscribe, () => {
    try { return window.localStorage.getItem(seenKey(account)) ?? ""; } catch { return ""; }
  }, () => null);
  const markSeen = useCallback((at: string) => {
    try {
      const current = window.localStorage.getItem(seenKey(account));
      if (current && Date.parse(current) >= Date.parse(at)) return;
      window.localStorage.setItem(seenKey(account), at);
      window.dispatchEvent(new Event(SEEN_EVENT));
    } catch { /* storage unavailable: the indicator only shows pending requests */ }
  }, [account]);
  return { seen, markSeen };
}
