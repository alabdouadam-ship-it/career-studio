"use client";
import { useCallback, useRef, useState } from "react";

import { weekTimeline, weekEventSegments } from "@/lib/calendar/week";

type WeekItem = { id: string; start: string; end: string; title: string; category: string };

export function CalendarWeek({ days, items, locale, addLabel, disabled, onAdd, onOpen }: {
  days: Date[]; items: WeekItem[]; locale: string; addLabel: string; disabled: boolean;
  onAdd: (date: Date) => void; onOpen: (id: string) => void;
}) {
  const timeline=weekTimeline(days);
  const [focus,setFocus]=useState({day:0,row:16});
  const pointer=useRef<{x:number;y:number}|null>(null);
  const activeFocus=timeline.cells[focus.day]?.[focus.row]?focus:{day:0,row:16};
  const scrollToMorning = useCallback((node: HTMLDivElement | null) => { if (node) node.scrollTop = 8 * 96; }, []);
  return <div className="calendar-week-scroll" ref={scrollToMorning}>
    <div className="calendar-week-layout">
      <div className="calendar-week-corner" />
      {days.map(day => <strong className="calendar-week-day" key={day.toISOString()}>{day.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" })}</strong>)}
      <div className="calendar-time-axis">{timeline.labels.map((label,row) => <time key={row}>{label}</time>)}</div>
      {days.map((day,dayIndex) => {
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
          return { item, lane, segments:weekEventSegments(item.start,item.end,timeline.cells[dayIndex]) };
        });
        return <div className="calendar-week-column" style={{height:timeline.labels.length*48}} key={day.toISOString()}>
          {timeline.cells[dayIndex].map((time,row) => {
            if(!time)return <div key={row} className="calendar-time-cell" aria-hidden="true" style={{background:"var(--secondary)",cursor:"default"}}/>;
            return <button key={row} className="calendar-time-cell" disabled={disabled} aria-label={addLabel + " - " + time.toLocaleString(locale,{timeZoneName:"short"})} title={addLabel}
              data-week-day={dayIndex} data-week-row={row}
              tabIndex={activeFocus.day===dayIndex&&activeFocus.row===row?0:-1}
              onFocus={()=>setFocus({day:dayIndex,row})}
              onDoubleClick={() => onAdd(time)}
              onClick={event=>{if(event.detail===0)onAdd(time);}}
              onPointerDown={event=>{pointer.current={x:event.clientX,y:event.clientY};}}
              onPointerCancel={()=>{pointer.current=null;}}
              onPointerUp={event=>{const origin=pointer.current;pointer.current=null;if(origin&&(event.pointerType==="touch"||event.pointerType==="pen")&&Math.hypot(event.clientX-origin.x,event.clientY-origin.y)<10)onAdd(time);}}
              onKeyDown={event => {
                const delta=({ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]} as Record<string,number[]>)[event.key];
                if(!delta)return;
                event.preventDefault();
                const nextDay=Math.max(0,Math.min(days.length-1,dayIndex+delta[0]));
                let nextRow=Math.max(0,Math.min(timeline.labels.length-1,row+delta[1]));
                while(!timeline.cells[nextDay][nextRow]&&nextRow>=0&&nextRow<timeline.labels.length)nextRow+=delta[1]||1;
                const target=event.currentTarget.closest(".calendar-week-layout")?.querySelector<HTMLButtonElement>(`[data-week-day="${nextDay}"][data-week-row="${nextRow}"]`);
                target?.focus();
              }} />;
          })}
          {placed.flatMap(({ item, lane, segments }) => segments.map(({top,bottom},index) => <button key={item.id+":"+index} className={"calendar-week-event calendar-item category-" + item.category}
            style={{ top: top * 1.6, height: Math.max(24, (bottom - top) * 1.6), left: `${lane * 100 / laneEnds.length}%`, width: `${100 / laneEnds.length}%` }}
            title={item.title + " · " + new Date(item.start).toLocaleString(locale) + " — " + new Date(item.end).toLocaleString(locale)} onClick={() => onOpen(item.id)}>
            <strong>{new Date(item.start).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })} — {new Date(item.end).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}</strong>
            <span>{item.title}</span>
          </button>))}
        </div>;
      })}
    </div>
  </div>;
}
