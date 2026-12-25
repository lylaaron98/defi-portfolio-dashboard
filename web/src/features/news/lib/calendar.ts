const DAY = 86_400_000;

/** Every month from one date to another, such as 2026-01. */
export function monthsFrom(first: string, last: string): string[] {
  const months = [first.slice(0, 7)];
  while (months[months.length - 1] < last.slice(0, 7)) {
    const [year, month] = months[months.length - 1].split("-").map(Number);
    months.push(new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7));
  }
  return months;
}

/** A month in weeks from Monday. A day that belongs to another month is null. */
export function weeksOf(month: string): (string | null)[][] {
  const first = Date.parse(`${month}-01`);
  const before = (new Date(first).getUTCDay() + 6) % 7;
  const weeks: (string | null)[][] = [];
  for (let at = first - before * DAY; ; at += 7 * DAY) {
    const week = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(at + index * DAY).toISOString().slice(0, 10);
      return day.startsWith(month) ? day : null;
    });
    if (week.every((day) => day === null)) return weeks;
    weeks.push(week);
  }
}

export function inDays(from: string, to: string) {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY);
  return days === 0 ? "today" : days === 1 ? "tomorrow" : days < 0 ? "just now" : `in ${days} days`;
}
