import { describe, expect, it } from "vitest";
import { isWithinBusinessHours, isWithinCallingWindow } from "../server/lib/time";

describe("time window helpers", () => {
  it("returns true during configured business hours", () => {
    const date = new Date("2026-07-21T14:30:00.000Z");
    const open = isWithinBusinessHours(date, "America/New_York", {
      tuesday: {
        start: "09:00",
        end: "18:00"
      }
    });

    expect(open).toBe(true);
  });

  it("returns false outside configured business hours", () => {
    const date = new Date("2026-07-21T02:00:00.000Z");
    const open = isWithinBusinessHours(date, "America/New_York", {
      tuesday: {
        start: "09:00",
        end: "18:00"
      }
    });

    expect(open).toBe(false);
  });

  it("supports default outbound calling windows", () => {
    const insideWindow = isWithinCallingWindow(
      new Date("2026-07-21T16:00:00.000Z"),
      "America/Los_Angeles",
      "08:00",
      "21:00"
    );
    const outsideWindow = isWithinCallingWindow(
      new Date("2026-07-21T05:00:00.000Z"),
      "America/Los_Angeles",
      "08:00",
      "21:00"
    );

    expect(insideWindow).toBe(true);
    expect(outsideWindow).toBe(false);
  });
});
