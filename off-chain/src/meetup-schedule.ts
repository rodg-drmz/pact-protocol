type Schedule = {closes:number; confirmBy:number; early:number};
type ScheduleIssue = {field:keyof Schedule; message:string; earliest?:number};

const fiveMinutes = 5 * 60_000;

export function meetupScheduleIssue(schedule:Schedule, now:number):ScheduleIssue | undefined {
  const {closes,confirmBy,early} = schedule;
  if (!Number.isSafeInteger(closes) || closes <= now + fiveMinutes)
    return {field:"closes",message:"Choose a booking cutoff more than five minutes from now."};
  if (!Number.isSafeInteger(confirmBy) || confirmBy < closes + fiveMinutes)
    return {field:"confirmBy",message:"Set the host confirmation deadline at least five minutes after bookings close.",earliest:closes + fiveMinutes};
  if (!Number.isSafeInteger(early) || early <= confirmBy)
    return {field:"early",message:"The Meetup must start after the host confirmation deadline."};
  if (early >= now + 366 * 86_400_000)
    return {field:"early",message:"Choose a Meetup date within the next 366 days."};
}
