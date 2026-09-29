"use client";
import { useCallback } from "react";

type WeekItem = { id: string; start: string; end: string; title: string; category: string };

export function CalendarWeek({ days, items, locale, addLabel, disabled, onAdd, onOpen }: {
  days: Date[]; items: WeekItem[]; locale: string; addLabel: string; disabled: boolean;
  onAdd: (date: Date) => void; onOpen: (id: string) => void;
}) {
  const scrollToMorning = useCallback((node: HTMLDivElement | null) => { if (node) node.scrollTop = 8 * 96; }, []);
  return <div className="calendar-week-scroll" ref={scrollToMorning}>
    <div className="calendar-week-layout">
      <div className="calendar-week-corner" />
      {days.map(day => <strong className="calendar-week-day" key={day.toISOString()}>{day.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" })}</strong>)}
      <div className="calendar-time-axis">{Array.from({ length: 48 }, (_, row) => <time key={row}>{String(Math.floor(row / 2)).padStart(2, "0")}:{row % 2 ? "30" : "00"}</time>)}</div>
      {days.map(day => {
        const next = new Date(day); next.setDate(next.getDate() + 1);
        const events = items.filter(item => Date.parse(item.start) < next.getTime() && Date.parse(item.end) > day.getTime());
        // Give overlapping records their own lane, including availability behind an interview.
        const laneEnds: number[] = [];
        const placed = events.map(item => {
          const start = Math.max(day.getTime(), Date.parse(item.start));
          const end = Math.min(next.getTime(), Date.parse(item.end));
          let lane = laneEnds.findIndex(value => value <= start);
          if (lane < 0) lane = laneEnds.length;
          laneEnds[lane] = end;
          const startDate = new Date(start), endDate = new Date(end);
          const top = startDate.getHours() * 60 + startDate.getMinutes();
          const bottom = end === next.getTime() ? 1440 : endDate.getHours() * 60 + endDate.getMinutes();
          return { item, lane, top, bottom };
        });
        return <div className="calendar-week-column" key={day.toISOString()}>
          {Array.from({ length: 48 }, (_, row) => {
            const time = new Date(day); time.setHours(Math.floor(row / 2), row % 2 * 30, 0, 0);
            return <button key={row} className="calendar-time-cell" disabled={disabled} aria-label={addLabel + " · " + time.toLocaleString(locale)} title={addLabel}
              onDoubleClick={() => onAdd(time)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onAdd(time); } }} />;
          })}
          {placed.map(({ item, lane, top, bottom }) => <button key={item.id} className={"calendar-week-event calendar-item category-" + item.category}
            style={{ top: top * 1.6, height: Math.max(24, (bottom - top) * 1.6), left: `${lane * 100 / laneEnds.length}%`, width: `${100 / laneEnds.length}%` }}
            title={item.title + " · " + new Date(item.start).toLocaleString(locale) + " — " + new Date(item.end).toLocaleString(locale)} onClick={() => onOpen(item.id)}>
            <strong>{new Date(item.start).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })} — {new Date(item.end).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}</strong>
            <span>{item.title}</span>
          </button>)}
        </div>;
      })}
    </div>
  </div>;
}
