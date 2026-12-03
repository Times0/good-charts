import { isRecord } from "./util";

export type Formatter = (value: unknown) => string;

/** String form of a primitive chart value; objects never reach labels. */
export function plainText(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return value instanceof Date ? value.toISOString() : JSON.stringify(value);
}

const FORMAT_STYLES = [
  "auto",
  "number",
  "integer",
  "compact",
  "percent",
  "currency",
  "date",
  "datetime",
  "month",
  "year",
  "plain",
] as const;

type FormatStyle = (typeof FORMAT_STYLES)[number];

export interface FormatSpec {
  style: FormatStyle;
  decimals?: number;
  currency?: string;
  prefix?: string;
  suffix?: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function isUtcMidnight(date: Date): boolean {
  return date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0;
}

function formatDate(date: Date, style: FormatStyle): string {
  const year = date.getUTCFullYear();
  const month = MONTHS[date.getUTCMonth()];
  const day = date.getUTCDate();
  switch (style) {
    case "year":
      return String(year);
    case "month":
      return `${month} ${year}`;
    case "datetime":
      return `${month} ${day}, ${year} ${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
    case "date":
      return `${month} ${day}, ${year}`;
    default:
      if (!isUtcMidnight(date)) {
        return formatDate(date, "datetime");
      }
      return `${month} ${day}, ${year}`;
  }
}

function trimNumber(value: number, decimals: number | undefined): string {
  if (decimals !== undefined) {
    return value.toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  const magnitude = Math.abs(value);
  const maximumFractionDigits = magnitude >= 100 ? 0 : magnitude >= 10 ? 1 : 2;
  return value.toLocaleString(undefined, { maximumFractionDigits });
}

function formatNumber(value: number, spec: FormatSpec): string {
  switch (spec.style) {
    case "integer":
      return Math.round(value).toLocaleString();
    case "plain":
      return String(value);
    case "compact":
      return value.toLocaleString(undefined, {
        notation: "compact",
        maximumFractionDigits: spec.decimals ?? 1,
      });
    case "percent":
      return value.toLocaleString(undefined, {
        style: "percent",
        maximumFractionDigits: spec.decimals ?? (Math.abs(value) < 0.1 ? 1 : 0),
      });
    case "currency":
      return value.toLocaleString(undefined, {
        style: "currency",
        currency: spec.currency ?? "USD",
        notation: Math.abs(value) >= 100_000 ? "compact" : "standard",
        minimumFractionDigits: spec.decimals ?? (Number.isInteger(value) || Math.abs(value) >= 1000 ? 0 : 2),
        maximumFractionDigits: spec.decimals ?? (Number.isInteger(value) || Math.abs(value) >= 1000 ? 0 : 2),
      });
    case "number":
      return trimNumber(value, spec.decimals);
    default: {
      if (Math.abs(value) >= 10_000) {
        return value.toLocaleString(undefined, {
          notation: "compact",
          maximumFractionDigits: spec.decimals ?? 1,
        });
      }
      return trimNumber(value, spec.decimals);
    }
  }
}

export function createFormatter(spec: FormatSpec): Formatter {
  return (value) => {
    let text: string;
    if (value instanceof Date) {
      text = formatDate(value, spec.style);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      text = formatNumber(value, spec);
    } else {
      text = plainText(value);
    }
    return text === "" ? text : `${spec.prefix ?? ""}${text}${spec.suffix ?? ""}`;
  };
}

export const autoFormat = createFormatter({ style: "auto" });

/** Like autoFormat, but keeps four-digit integers (years) ungrouped. */
export function categoryFormat(values: readonly unknown[]): Formatter {
  const years = values.length > 0 && values.every((value) => (
    typeof value === "number" && Number.isInteger(value) && value >= 1000 && value <= 2999
  ));
  return years ? plainText : autoFormat;
}

export function parseFormat(value: unknown, name: string): FormatSpec | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "string") {
    if (!FORMAT_STYLES.includes(value as FormatStyle)) {
      throw new Error(`${name} must be one of ${FORMAT_STYLES.join(", ")}.`);
    }
    return { style: value as FormatStyle };
  }
  if (!isRecord(value)) {
    throw new Error(`${name} must be a format name or a mapping.`);
  }
  const allowed = ["style", "decimals", "currency", "prefix", "suffix"];
  const extra = Object.keys(value).find((key) => !allowed.includes(key));
  if (extra) {
    throw new Error(`${name} does not support "${extra}". Use ${allowed.join(", ")}.`);
  }
  const style = value.style ?? "auto";
  if (typeof style !== "string" || !FORMAT_STYLES.includes(style as FormatStyle)) {
    throw new Error(`${name}.style must be one of ${FORMAT_STYLES.join(", ")}.`);
  }
  const { decimals, currency, prefix, suffix } = value;
  if (decimals !== undefined && (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 10)) {
    throw new Error(`${name}.decimals must be an integer from 0 to 10.`);
  }
  for (const [key, entry] of Object.entries({ currency, prefix, suffix })) {
    if (entry !== undefined && typeof entry !== "string") {
      throw new Error(`${name}.${key} must be a string.`);
    }
  }
  return {
    style: style as FormatStyle,
    decimals: decimals,
    currency: currency as string | undefined,
    prefix: prefix as string | undefined,
    suffix: suffix as string | undefined,
  };
}
