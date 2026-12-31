export type RecurrenceOptions = { from: string; until: string; time: string; duration: number; weekdays: number[]; excluded: string[] };
const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
function localDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error("dates");
  const d = new Date(`${value}T12:00`);
  if (!Number.isFinite(d.getTime()) || dateKey(d) !== value) throw Error("dates");
  return d;
}
/** Iterate local dates, not 24h UTC increments, to preserve wall time across DST. */
export function recurrenceTimes(options: RecurrenceOptions) {
  const {from, until, time, duration, weekdays, excluded} = options;
  const first = localDay(from), last = localDay(until);
  if (last < first || (last.getTime()-first.getTime())/86400000 > 366) throw Error("dates");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isInteger(duration) || duration < 15 || duration > 240 || duration % 5) throw Error("time");
  if (!weekdays.length || weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) throw Error("weekdays");
  const excludedDays = new Set(excluded);
  const result: {starts_at:string; ends_at:string}[] = [];
  for (const day = new Date(first); day <= last; day.setDate(day.getDate()+1)) {
    const key = dateKey(day);
    if (!weekdays.includes(day.getDay()) || excludedDays.has(key)) continue;
    const start = new Date(`${key}T${time}`);
    if (dateKey(start)!==key || `${String(start.getHours()).padStart(2,"0")}:${String(start.getMinutes()).padStart(2,"0")}`!==time) throw Error("dst");
    result.push({starts_at:start.toISOString(), ends_at:new Date(start.getTime()+duration*60000).toISOString()});
    if(result.length>180) throw Error("limit");
  }
  return result;
}
