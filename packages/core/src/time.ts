export interface NewYorkDateParts {
  year: number;
  month: number;
  day: number;
  weekday: string;
  hour: number;
  minute: number;
  dateStr: string;
}

const NY_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * Extracts calendar and clock components in America/New_York (DST-aware).
 */
export function getNewYorkParts(nowMs: number): NewYorkDateParts {
  const parts = NY_FORMATTER.formatToParts(new Date(nowMs));
  const map = new Map<string, string>();
  for (const part of parts) {
    if (part.type !== "literal") {
      map.set(part.type, part.value);
    }
  }

  const year = Number(map.get("year"));
  const month = Number(map.get("month"));
  const day = Number(map.get("day"));
  const hour = Number(map.get("hour")) % 24;
  const minute = Number(map.get("minute"));
  const weekday = map.get("weekday") ?? "";

  const dateStr = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, weekday, hour, minute, dateStr };
}

/**
 * Returns true if nowMs falls within Monday-Friday 09:30..16:00 America/New_York.
 */
export function isUsMarketOpenWindow(nowMs: number): boolean {
  const ny = getNewYorkParts(nowMs);
  if (ny.weekday === "Sat" || ny.weekday === "Sun") {
    return false;
  }
  const minutesSinceMidnight = ny.hour * 60 + ny.minute;
  return minutesSinceMidnight >= 9 * 60 + 30 && minutesSinceMidnight <= 16 * 60;
}

/**
 * Counts weekday (Mon-Fri) business days strictly after startDateStr up to and including endDateStr.
 */
export function countBusinessDaysBetween(startDateStr: string, endDateStr: string): number {
  const startMs = Date.parse(`${startDateStr}T00:00:00Z`);
  const endMs = Date.parse(`${endDateStr}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 0;
  }

  const dayMs = 24 * 60 * 60 * 1000;
  let count = 0;
  for (let t = startMs + dayMs; t <= endMs; t += dayMs) {
    const dayOfWeek = new Date(t).getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      count++;
    }
  }
  return count;
}
