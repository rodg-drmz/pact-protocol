import {describe,expect,it} from "vitest";
import {meetupScheduleIssue} from "./meetup-schedule.js";

describe("Meetup booking and confirmation times",()=>{
  const now=Date.parse("2026-12-12T08:23:00-08:00");
  const closes=Date.parse("2026-12-13T09:30:00-08:00");
  const early=Date.parse("2026-12-14T08:23:00-08:00");
  const firstDeadline=closes + 5 * 60_000;

  it("identifies a zero-length confirmation window and accepts the first eligible minute",()=>{
    expect(meetupScheduleIssue({closes,confirmBy:closes,early},now)).toMatchObject({field:"confirmBy",earliest:firstDeadline});
    expect(meetupScheduleIssue({closes,confirmBy:firstDeadline,early},now)).toBeUndefined();
  });
  it("distinguishes an expired registration cutoff from an event that starts too early",()=>{
    expect(meetupScheduleIssue({closes:now,confirmBy:firstDeadline,early},now)?.field).toBe("closes");
    expect(meetupScheduleIssue({closes,confirmBy:early,early},now)?.field).toBe("early");
  });
});
