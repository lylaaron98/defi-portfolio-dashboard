/** Finds any of these whole words. Each line is a list, with | between the words. */
export const matcher = (list: string, flags = "iu") =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${list
      .trim()
      .split(/\s*\n\s*/)
      .join("|")})(?![\\p{L}\\p{N}])`,
    flags,
  );
