import { google } from "googleapis";
import { addMinutes } from "../../server/lib/time";
import type { CalendarSlot } from "../../server/lib/types";

export interface AvailabilityRequest {
  start: string;
  end: string;
  timezone: string;
}

export interface BookConsultationRequest {
  name: string;
  phone: string;
  email: string;
  slot: string;
  timezone: string;
  notes?: string;
}

export class GoogleCalendarService {
  private readonly calendar;

  constructor(
    private readonly calendarId: string,
    clientEmail: string,
    privateKey: string
  ) {
    const auth = new google.auth.JWT({
      email: clientEmail,
      key: privateKey,
      scopes: ["https://www.googleapis.com/auth/calendar"]
    });

    this.calendar = google.calendar({
      version: "v3",
      auth
    });
  }

  async checkAvailability(request: AvailabilityRequest): Promise<CalendarSlot[]> {
    const start = new Date(request.start);
    const end = new Date(request.end);
    const busy = await this.calendar.freebusy.query({
      requestBody: {
        timeMin: start.toISOString(),
        timeMax: end.toISOString(),
        timeZone: request.timezone,
        items: [{ id: this.calendarId }]
      }
    });

    const busyWindows =
      busy.data.calendars?.[this.calendarId]?.busy?.map((item) => ({
        start: new Date(item.start ?? ""),
        end: new Date(item.end ?? "")
      })) ?? [];

    const slots: CalendarSlot[] = [];
    let cursor = new Date(start);

    while (cursor < end && slots.length < 8) {
      const slotEnd = addMinutes(cursor, 30);
      const overlaps = busyWindows.some((window) => cursor < window.end && slotEnd > window.start);
      if (!overlaps) {
        slots.push({
          start: cursor.toISOString(),
          end: slotEnd.toISOString()
        });
      }
      cursor = slotEnd;
    }

    return slots;
  }

  async bookConsultation(request: BookConsultationRequest): Promise<{ eventId: string; end: string }> {
    const slotStart = new Date(request.slot);
    const slotEnd = addMinutes(slotStart, 30);
    const response = await this.calendar.events.insert({
      calendarId: this.calendarId,
      requestBody: {
        summary: `Consultation - ${request.name}`,
        description: `Phone: ${request.phone}\nEmail: ${request.email}\nNotes: ${request.notes ?? "n/a"}`,
        start: {
          dateTime: slotStart.toISOString(),
          timeZone: request.timezone
        },
        end: {
          dateTime: slotEnd.toISOString(),
          timeZone: request.timezone
        },
        attendees: [{ email: request.email }]
      },
      sendUpdates: "all"
    });

    return {
      eventId: response.data.id ?? "",
      end: slotEnd.toISOString()
    };
  }
}
