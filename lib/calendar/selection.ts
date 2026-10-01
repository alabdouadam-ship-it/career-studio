import type { CalendarSlot } from "./types.ts";

export function sameCalendarSlot(a: CalendarSlot, b: CalendarSlot) {
  return a.slot_id===b.slot_id && Date.parse(a.starts_at)===Date.parse(b.starts_at) && Date.parse(a.ends_at)===Date.parse(b.ends_at);
}

export function availableSelection(selected: CalendarSlot|null, slots: CalendarSlot[], cutoffHours: number, now: number) {
  return Boolean(selected && Date.parse(selected.starts_at)>=now+cutoffHours*3600000 && slots.some(slot=>sameCalendarSlot(slot,selected)));
}
