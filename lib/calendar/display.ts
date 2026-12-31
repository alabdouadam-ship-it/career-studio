import type { CalendarData, CalendarEntry, CalendarBooking } from "./types.ts";

type CalendarItem = {
  id: string; start: string; end: string; title: string; category: string; status: string;
  entry: CalendarEntry | null; booking: CalendarBooking | null;
};

/** Keep the original availability intact so cancellation and moving restore it. */
export function calendarItems(data: CalendarData, includeClosed = false): CalendarItem[] {
  const items: CalendarItem[] = [];
  const occupied = [
    ...data.bookings.filter(b => b.status === "confirmed" || b.status === "completed"),
    ...data.entries.filter(e => e.category !== "availability"),
  ].map(record => [Date.parse(record.starts_at), Date.parse(record.ends_at)]);

  for (const entry of data.entries) {
    const base = { title: entry.availability_group ? `${entry.title} · ${entry.availability_group}` : entry.title, category: entry.category, entry, booking: null };
    if (entry.category !== "availability") {
      items.push({ ...base, id: entry.id, start: entry.starts_at, end: entry.ends_at, status: "activity" });
      continue;
    }
    const origin = Date.parse(entry.starts_at), end = Date.parse(entry.ends_at);
    let free = [[origin, end]];
    for (const [a, b] of occupied) {
      free = free.flatMap(([start, finish]) => {
        if (a >= finish || b <= start) return [[start, finish]];
        if (entry.mode === "fixed") return [];
        return [[start, Math.min(a, finish)], [Math.max(b, start), finish]].filter(([x, y]) => x < y);
      });
    }
    for (const [start, finish] of free) {
      // Match the offered starts (15-minute steps anchored at the original start).
      const firstStart = origin + Math.ceil((start - origin) / 900000) * 900000;
      if (firstStart + entry.duration * 60000 > finish) continue;
      items.push({ ...base, id: `${entry.id}:${start}`, start: new Date(start).toISOString(), end: new Date(finish).toISOString(), status: "free" });
    }
  }
  for (const booking of data.bookings) {
    if (!includeClosed && (booking.status === "cancelled" || booking.status === "declined")) continue;
    items.push({ id: booking.id, start: booking.starts_at, end: booking.ends_at, title: booking.person + " · " + booking.company,
      category: "interviews", status: booking.status, entry: null, booking });
  }
  return items.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
