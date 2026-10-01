/** A shared wall-clock grid, including repeated hours and missing spring hours. */
export function weekTimeline(days: Date[]) {
  const allKeys = new Set<number>();
  const slots = days.map(day => {
    const end = new Date(day); end.setDate(end.getDate() + 1);
    const seen = new Map<number, number>();
    const result = new Map<number, Date>();
    for (let at = day.getTime(); at < end.getTime(); at += 30 * 60000) {
      const date = new Date(at), minute = date.getHours() * 60 + date.getMinutes();
      const occurrence = seen.get(minute) ?? 0;
      seen.set(minute, occurrence + 1);
      // Repeated 02:00 and 02:30 follow the first occurrence of that hour.
      const key = date.getHours() * 1000 + occurrence * 100 + date.getMinutes();
      result.set(key, date); allKeys.add(key);
    }
    return result;
  });
  const keys = [...allKeys].sort((a,b) => a-b);
  const cells = slots.map(slot => keys.map(key => slot.get(key) ?? null));
  const labels = keys.map(key => `${String(Math.floor(key/1000)).padStart(2,"0")}:${String(key%100).padStart(2,"0")}${key%1000>=100?" (2)":""}`);
  return { cells, labels };
}

/** Split events across real cells so nonexistent/repeated hours stay accurate. */
export function weekEventSegments(start: string, end: string, cells: (Date|null)[]) {
  const a=Date.parse(start), b=Date.parse(end);
  const segments: { top:number; bottom:number }[]=[];
  cells.forEach((cell,row)=>{
    if(!cell)return;
    const time=cell.getTime(), from=Math.max(a,time), to=Math.min(b,time+1800000);
    if(to<=from)return;
    const top=row*30+(from-time)/60000, bottom=row*30+(to-time)/60000;
    const previous=segments.at(-1);
    if(previous&&previous.bottom===top)previous.bottom=bottom;
    else segments.push({top,bottom});
  });
  return segments;
}
