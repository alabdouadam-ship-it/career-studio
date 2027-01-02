// RFC 5545: escaped TEXT, CRLF and folding at 75 UTF-8 octets.
// Never exports private notes, AI preparation, or management links.
export function calendarFile(
  event: { id: string; title: string; start: string; end?: string; day?: boolean; revision?: number; location?: string },
  now = new Date(),
) {
  const escape = (value: string) =>
    value.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
  const instant = (value: string) =>
    new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  if (
    event.day &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(event.start) || new Date(event.start).toISOString().slice(0, 10) !== event.start)
  ) {
    throw new Error("Invalid calendar date");
  }
  if (!event.day && (!event.end || Date.parse(event.end) <= Date.parse(event.start))) {
    throw new Error("Invalid calendar interval");
  }
  const safeLocation = event.location?.trim();
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Career Studio//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${escape(event.id)}@career-studio`,
    `DTSTAMP:${instant(now.toISOString())}`,
    `SEQUENCE:${Math.max(0, Math.floor(event.revision ?? 0))}`,
    event.day ? `DTSTART;VALUE=DATE:${event.start.replace(/-/g, "")}` : `DTSTART:${instant(event.start)}`,
    ...(event.day ? [] : [`DTEND:${instant(event.end!)}`]),
    `SUMMARY:${escape(event.title)}`,
    ...(safeLocation ? [`LOCATION:${escape(safeLocation.slice(0, 300))}`] : []),
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return (
    lines
      .map((line) => {
        let output = "";
        let length = 0;
        for (const character of line) {
          const bytes = new TextEncoder().encode(character).length;
          if (length + bytes > 75) {
            output += "\r\n ";
            length = 1;
          }
          output += character;
          length += bytes;
        }
        return output;
      })
      .join("\r\n") + "\r\n"
  );
}

/**
 * Builds a Google Calendar event template URL transferring ONLY title, UTC interval, and optional safe location.
 * Private notes, AI preparation, and invitation links are never included.
 */
export function googleCalendarUrl(event: { title: string; start: string; end: string; location?: string }): string {
  const fmt = (value: string) =>
    new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  if (!Number.isFinite(Date.parse(event.start)) || !Number.isFinite(Date.parse(event.end)) || Date.parse(event.end) <= Date.parse(event.start)) {
    throw new Error("Invalid calendar interval");
  }
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title.trim().slice(0, 200),
    dates: `${fmt(event.start)}/${fmt(event.end)}`,
  });
  if (event.location?.trim()) {
    params.set("location", event.location.trim().slice(0, 300));
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
