import { isRecord } from "./util";

export type Row = Record<string, unknown>;

export interface DataSources {
  shared?: readonly unknown[];
  named: Record<string, readonly unknown[]>;
}

const ISO_DATE = /^\d{4}-\d{2}(-\d{2})?([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

export function isDateString(value: unknown): value is string {
  return typeof value === "string" && ISO_DATE.test(value.trim());
}

function toDate(value: string): Date {
  const trimmed = value.trim();
  // A bare YYYY-MM is a month; anchor it to the first day in UTC.
  const normalized = /^\d{4}-\d{2}$/.test(trimmed) ? `${trimmed}-01` : trimmed.replace(" ", "T");
  return new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(normalized) || normalized.length === 10 ? normalized : `${normalized}Z`);
}

function parseScalar(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return null;
  }
  const numeric = trimmed.replace(/,/g, "");
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?%?$/i.test(numeric)) {
    const value = Number(numeric.replace(/%$/, ""));
    if (Number.isFinite(value)) {
      return numeric.endsWith("%") ? value / 100 : value;
    }
  }
  if (trimmed === "true" || trimmed === "false") {
    return trimmed === "true";
  }
  return trimmed;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === "\"" && line[index + 1] === "\"") {
        current += "\"";
        index += 1;
      } else if (char === "\"") {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === "\"") {
      quoted = true;
    } else if (char === delimiter) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

/** Parses a small CSV/TSV block (header row first) into typed rows. */
export function parseCsv(source: string): Row[] {
  const lines = source.split(/\r?\n/).filter((line) => line.trim() !== "");
  const [headerLine, ...bodyLines] = lines;
  if (!headerLine) {
    return [];
  }
  const delimiter = headerLine.includes("\t") ? "\t" : headerLine.includes(";") && !headerLine.includes(",") ? ";" : ",";
  const headers = splitCsvLine(headerLine, delimiter).map((header) => header.trim());
  return bodyLines.map((line) => {
    const cells = splitCsvLine(line, delimiter);
    const row: Row = {};
    headers.forEach((header, index) => {
      row[header] = parseScalar(cells[index] ?? "");
    });
    return row;
  });
}

/** Converts every field whose non-empty values are all ISO dates into Date objects. */
export function coerceDates(rows: readonly unknown[]): readonly unknown[] {
  const records = rows.filter(isRecord);
  if (records.length === 0) {
    return rows;
  }
  const fields = new Set<string>();
  for (const row of records) {
    for (const key of Object.keys(row)) {
      fields.add(key);
    }
  }
  const dateFields = [...fields].filter((field) => {
    let seen = false;
    for (const row of records) {
      const value = row[field];
      if (value === null || value === undefined || value === "") {
        continue;
      }
      if (!isDateString(value)) {
        return false;
      }
      seen = true;
    }
    return seen;
  });
  if (dateFields.length === 0) {
    return rows;
  }
  return rows.map((row) => {
    if (!isRecord(row)) {
      return row;
    }
    const copy: Row = { ...row };
    for (const field of dateFields) {
      const value = copy[field];
      if (isDateString(value)) {
        copy[field] = toDate(value);
      }
    }
    return copy;
  });
}

function normalizeRows(value: unknown, name: string): readonly unknown[] {
  if (typeof value === "string") {
    return coerceDates(parseCsv(value));
  }
  if (!Array.isArray(value)) {
    throw new Error(`${name} must be an array of rows or a CSV string.`);
  }
  return coerceDates(value);
}

export function parseDataSources(value: unknown): DataSources {
  if (value === undefined || value === null) {
    return { named: {} };
  }
  if (Array.isArray(value) || typeof value === "string") {
    return { shared: normalizeRows(value, "data"), named: {} };
  }
  if (!isRecord(value)) {
    throw new Error("data must be an array, a CSV string, or a mapping of named data sets.");
  }
  const named: Record<string, readonly unknown[]> = {};
  for (const [name, rows] of Object.entries(value)) {
    named[name] = normalizeRows(rows, `data.${name}`);
  }
  return { named };
}

export function resolveData(
  value: unknown,
  sources: DataSources,
  owner: string,
): readonly unknown[] {
  if (value === undefined) {
    if (sources.shared) {
      return sources.shared;
    }
    const names = Object.keys(sources.named);
    if (names.length === 1) {
      return sources.named[names[0]];
    }
    throw new Error(`${owner} needs data because the chart has no shared data array.`);
  }
  if (Array.isArray(value)) {
    return coerceDates(value);
  }
  if (typeof value === "string") {
    const data = sources.named[value];
    if (!data) {
      throw new Error(`${owner} references unknown data set "${value}".`);
    }
    return data;
  }
  throw new Error(`${owner}.data must be a named data set or an inline array.`);
}

export function fieldValues(rows: readonly unknown[], field: string): unknown[] {
  return rows.map((row) => (isRecord(row) ? row[field] : undefined));
}

export function hasField(rows: readonly unknown[], field: string): boolean {
  return rows.some((row) => isRecord(row) && field in row);
}

export function firstRecord(rows: readonly unknown[]): Row | undefined {
  return rows.find(isRecord);
}
