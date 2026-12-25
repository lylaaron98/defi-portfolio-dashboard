const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** The day and time in New York, such as 2028-01-07, 08:30 and 08:30:05. */
export function inNewYork(at: string | number | Date) {
  const found = Object.fromEntries(
    parts.formatToParts(new Date(at)).map(({ type, value }) => [type, value]),
  );
  const time = `${found.hour}:${found.minute}`;
  return {
    day: `${found.year}-${found.month}-${found.day}`,
    time,
    exact: `${time}:${found.second}`,
  };
}

const HOUR = 3_600_000;

/** The moment of a New York day and time. It tries both of New York's distances from UTC. */
export function momentOf(day: string, time: string) {
  const asUtc = Date.parse(`${day}T${time}:00Z`);
  const found = [4, 5]
    .map((hours) => asUtc + hours * HOUR)
    .find((at) => inNewYork(at).time === time);
  return found ?? asUtc + 5 * HOUR;
}

/** The day and time where this device is. Only for after a click, because the server can't know it. */
export function onThisDevice(at: number) {
  const date = new Date(at);
  const two = (part: number) => String(part).padStart(2, "0");
  return {
    day: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`,
    time: `${two(date.getHours())}:${two(date.getMinutes())}`,
  };
}
