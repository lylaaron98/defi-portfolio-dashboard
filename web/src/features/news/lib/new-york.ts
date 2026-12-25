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
