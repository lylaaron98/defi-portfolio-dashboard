import { type Field, FIELDS, type Kind, KINDS, type Texts } from "./fields";

/** Far more than anyone types by hand, and small enough to read at once. */
export const MOST_ROWS = 5000;
export const MOST_BYTES = 2_000_000;

/** Splits a spreadsheet's text into its cells. A cell in quotes can hold commas and new lines. */
export function cellsOf(text: string, between: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let at = 0; at < text.length; at += 1) {
    const letter = text[at];
    if (quoted) {
      if (letter !== '"') cell += letter;
      else if (text[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else quoted = false;
    } else if (letter === '"' && !cell) quoted = true;
    else if (letter === between) endCell();
    else if (letter === "\n") endRow();
    else if (letter !== "\r") cell += letter;
  }
  if (cell || row.length) endRow();
  return rows;
}

const plain = (label: string) => label.toLowerCase().replace(/[^a-z]/g, "");
const EXAMPLE = /^example\b/i;

export type ReadFile =
  | { kind: Kind; rows: { line: number; texts: Texts }[]; examples: number; problem?: undefined }
  | { problem: string };

/** Finds out which template a file came from by its headings, and reads its lines. */
export function readTemplate(text: string): ReadFile {
  const content = text.replace(/^\ufeff/, "");
  const [top = ""] = content.split("\n", 1);
  // Excel puts semicolons between cells where a comma is the decimal point
  const between = [",", ";", "\t"].reduce((best, each) =>
    top.split(each).length > top.split(best).length ? each : best,
  );
  const [headings = [], ...lines] = cellsOf(content, between);
  const found = headings.map(plain);
  const called = ({ label, before }: Field, heading: string) =>
    heading === plain(label) || (before !== undefined && heading === plain(before));
  const has = (field: Field) => found.some((heading) => called(field, heading));
  // Trades name their simulation too, so the template with the most headings here is the one
  const [kind] = KINDS.filter((each) =>
    FIELDS[each].every((field) => !field.required || has(field)),
  ).sort((one, other) => FIELDS[other].filter(has).length - FIELDS[one].filter(has).length);
  if (!kind) {
    return {
      problem:
        "This doesn’t have a template’s headings. Download a template and keep its first line as it is.",
    };
  }
  const keys = found.map((each) => FIELDS[kind].find((field) => called(field, each))?.key);
  const filled = lines
    .map((cells, index) => ({
      line: index + 2,
      texts: Object.fromEntries(
        keys.flatMap((key, column) => (key ? [[key, (cells[column] ?? "").trim()]] : [])),
      ),
    }))
    .filter(({ texts }) => Object.values(texts).some(Boolean));
  const rows = filled.filter(({ texts }) => !EXAMPLE.test(texts[FIELDS[kind][0].key]));
  if (rows.length > MOST_ROWS) {
    return { problem: `This has more than ${MOST_ROWS} lines. Split it into smaller files.` };
  }
  return { kind, rows, examples: filled.length - rows.length };
}

const quote = (cell: string) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);

/** An empty table with a line or two to copy. Those lines are skipped if they're left in. */
export function templateOf(kind: Kind): string {
  const fields = FIELDS[kind];
  const examples = fields[0].examples.map((_, row) => fields.map((each) => each.examples[row]));
  const lines = [fields.map(({ label }) => label), ...examples];
  // The mark at the front tells Excel how the letters are stored
  return `\ufeff${lines.map((cells) => cells.map(quote).join(",")).join("\r\n")}\r\n`;
}

/** The text of a chosen file, or why it can't be read. */
export async function textOf(file: File): Promise<{ text: string } | { problem: string }> {
  if (file.size > MOST_BYTES) return { problem: "This file is over 2 MB, which is too big." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Excel's own files are zip files, or start with these bytes when they're older
  if ((bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) {
    return {
      problem:
        "This is an Excel workbook. In Excel, use Save As and pick CSV UTF-8, then upload that.",
    };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    // Excel's plain CSV choice on Windows
    return { text: new TextDecoder("windows-1252").decode(bytes) };
  }
}

export function download(name: string, text: string, type: string) {
  const address = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 10_000);
}
