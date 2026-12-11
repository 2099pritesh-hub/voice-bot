import type { BusinessHourWindow } from "./types";

function parseTimeToMinutes(input: string): number {
  const [hour, minute] = input.split(":").map((part) => Number(part));
  return hour * 60 + minute;
}

function getWeekday(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    timeZone
  })
    .format(date)
    .toLowerCase();
}

function getMinutesInTimezone(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone
  }).formatToParts(date);

  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

function isMinuteWithinWindow(minutes: number, window: BusinessHourWindow): boolean {
  const start = parseTimeToMinutes(window.start);
  const end = parseTimeToMinutes(window.end);

  if (end >= start) {
    return minutes >= start && minutes <= end;
  }

  return minutes >= start || minutes <= end;
}

export function isWithinBusinessHours(
  date: Date,
  timeZone: string,
  businessHours: Partial<Record<string, BusinessHourWindow>>
): boolean {
  const weekday = getWeekday(date, timeZone);
  const window = businessHours[weekday];

  if (!window) {
    return false;
  }

  return isMinuteWithinWindow(getMinutesInTimezone(date, timeZone), window);
}

export function isWithinCallingWindow(date: Date, timeZone: string, start: string, end: string): boolean {
  return isMinuteWithinWindow(getMinutesInTimezone(date, timeZone), { start, end });
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}
