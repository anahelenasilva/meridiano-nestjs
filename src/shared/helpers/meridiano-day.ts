const MERIDIANO_TIME_ZONE = 'America/Sao_Paulo';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const DAYS_PER_UNIT = { days: 1, weeks: 7 } as const;
const MONTHS_PER_UNIT = { months: 1, years: 12 } as const;

export type CalendarUnit =
  | keyof typeof DAYS_PER_UNIT
  | keyof typeof MONTHS_PER_UNIT;

const zonedFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: MERIDIANO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function numericPart(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): number {
  const part = parts.find((candidate) => candidate.type === type);
  if (!part) {
    throw new Error(
      `Intl returned no ${type} for ${MERIDIANO_TIME_ZONE}; the runtime is missing time zone data`,
    );
  }
  return Number(part.value);
}

function zonedFields(instant: Date) {
  const parts = zonedFormat.formatToParts(instant);
  return {
    year: numericPart(parts, 'year'),
    month: numericPart(parts, 'month'),
    day: numericPart(parts, 'day'),
    hour: numericPart(parts, 'hour'),
    minute: numericPart(parts, 'minute'),
    second: numericPart(parts, 'second'),
  };
}

function calendarDate(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

function parseCalendarDate(date: string) {
  if (DATE_ONLY.test(date)) {
    const [year, month, day] = date.split('-').map(Number);
    // Round-tripping rejects a day the month does not have: Date.UTC rolls
    // February 30 forward to March 2 rather than refusing it.
    // https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/UTC
    if (calendarDate(year, month, day) === date) {
      return { year, month, day };
    }
  }

  throw new Error(
    `A Meridiano Day is a calendar date as YYYY-MM-DD, got "${date}"`,
  );
}

function offsetMs(instant: Date): number {
  const { year, month, day, hour, minute, second } = zonedFields(instant);
  const asIfUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return asIfUtc - (instant.getTime() - instant.getMilliseconds());
}

export function meridianoDate(instant: Date): string {
  const { year, month, day } = zonedFields(instant);
  return calendarDate(year, month, day);
}

export function subtractFromMeridianoDate(
  instant: Date,
  amount: number,
  unit: CalendarUnit,
): string {
  const { year, month, day } = zonedFields(instant);

  if (unit === 'days' || unit === 'weeks') {
    return calendarDate(year, month, day - amount * DAYS_PER_UNIT[unit]);
  }

  const months = amount * MONTHS_PER_UNIT[unit];
  const lastDayOfTargetMonth = new Date(
    Date.UTC(year, month - months, 0),
  ).getUTCDate();
  return calendarDate(
    year,
    month - months,
    Math.min(day, lastDayOfTargetMonth),
  );
}

export function startOfMeridianoDay(date: string): Date {
  const { year, month, day } = parseCalendarDate(date);
  const midnightAsIfUtc = Date.UTC(year, month - 1, day);

  // The zone's offset is a function of an instant, so landing on the instant
  // whose wall clock reads midnight takes a second pass: the first guess can
  // sit on the far side of a transition.
  // https://github.com/eggert/tz/blob/2025b/southamerica#L1043-L1046
  const firstGuess = midnightAsIfUtc - offsetMs(new Date(midnightAsIfUtc));
  const start = new Date(midnightAsIfUtc - offsetMs(new Date(firstGuess)));

  // A midnight that a forward jump skipped never happens, and that day starts
  // at the jump instead. Sao Paulo moved its clocks at midnight until Brazil
  // abolished DST in 2019, so its old October days need this.
  // https://github.com/eggert/tz/blob/2025b/southamerica#L921-L958
  return meridianoDate(start) === date ? start : new Date(firstGuess);
}

export function startOfNextMeridianoDay(date: string): Date {
  const { year, month, day } = parseCalendarDate(date);
  return startOfMeridianoDay(calendarDate(year, month, day + 1));
}
