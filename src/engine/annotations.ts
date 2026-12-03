import type { MarkSpec } from "./marks";
import type { AxisUsage } from "./scales";
import { isRecord, optionalText } from "./util";

type Position = string | number | Date;

function isPosition(value: unknown): value is Position {
  return typeof value === "string" || typeof value === "number" || value instanceof Date;
}

function toPosition(value: unknown, sample: unknown[]): Position {
  // Match the axis: ISO strings become Dates when the axis holds Dates.
  if (typeof value === "string" && sample.some((entry) => entry instanceof Date)) {
    const date = new Date(/^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value);
    if (!Number.isNaN(date.getTime())) {
      return date;
    }
  }
  return value as Position;
}

/** The far end of an axis: the maximum for numbers and dates, else the last category. */
function farEnd(values: unknown[]): Position | undefined {
  const present = values.filter(isPosition);
  if (present.length === 0) {
    return undefined;
  }
  if (present.every((value) => typeof value === "number")) {
    return Math.max(...present);
  }
  if (present.every((value) => value instanceof Date)) {
    return new Date(Math.max(...present.map((value) => value.getTime())));
  }
  return present[present.length - 1];
}

/**
 * Expands `annotations` into rule, dot, and text marks:
 * - `{ y: 70, label: Goal }` draws a dashed horizontal line,
 * - `{ x: Week 3, label: Launch }` draws a dashed vertical line,
 * - `{ x: Week 3, y: 80, label: Peak }` circles a point.
 */
export function compileAnnotations(value: unknown, usage: { x: AxisUsage; y: AxisUsage }): MarkSpec[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error("annotations must be a list.");
  }
  const marks: MarkSpec[] = [];
  value.forEach((entry, index) => {
    const name = `annotations[${index}]`;
    if (!isRecord(entry)) {
      throw new Error(`${name} must be a mapping with x and/or y.`);
    }
    const { x, y } = entry;
    if (x === undefined && y === undefined) {
      throw new Error(`${name} needs x, y, or both.`);
    }
    for (const [key, position] of [["x", x], ["y", y]] as const) {
      if (position !== undefined && !isPosition(position)) {
        throw new Error(`${name}.${key} must be a number, date, or category.`);
      }
    }
    const label = optionalText(entry.label, `${name}.label`);
    const color = typeof entry.color === "string" ? entry.color : "muted";
    const style = entry.style ?? "dashed";
    if (style !== "dashed" && style !== "solid" && style !== "dotted") {
      throw new Error(`${name}.style must be dashed, solid, or dotted.`);
    }
    const dash = style === "dashed" ? "5 4" : style === "dotted" ? "1.5 3" : undefined;
    const ax = x === undefined ? undefined : toPosition(x, usage.x.values);
    const ay = y === undefined ? undefined : toPosition(y, usage.y.values);

    if (ax !== undefined && ay !== undefined) {
      const point = [{ x: ax, y: ay, label: label ?? "" }];
      marks.push({ name: "dot", options: { x: "x", y: "y", r: 6, fill: "none", stroke: color, strokeWidth: 2 }, data: point });
      if (label) {
        marks.push({ name: "text", options: { x: "x", y: "y", text: "label", dy: -14, fill: color, fontWeight: 600 }, data: point });
      }
      return;
    }

    const lineOptions = { stroke: color, strokeWidth: 1.5, ...(dash ? { strokeDasharray: dash } : {}) };
    if (ay !== undefined) {
      marks.push({ name: "ruleY", options: lineOptions, data: [ay] });
      const end = farEnd(usage.x.values);
      if (label && end !== undefined) {
        marks.push({
          name: "text",
          options: { x: "x", y: "y", text: "label", anchor: "end", dy: -7, fill: color, fontWeight: 600 },
          data: [{ x: end, y: ay, label }],
        });
      }
    } else if (ax !== undefined) {
      marks.push({ name: "ruleX", options: lineOptions, data: [ax] });
      const top = farEnd(usage.y.values.filter((entry) => typeof entry === "number"));
      if (label && top !== undefined) {
        marks.push({
          name: "text",
          options: { x: "x", y: "y", text: "label", anchor: "start", dx: 6, dy: 4, fill: color, fontWeight: 600 },
          data: [{ x: ax, y: top, label }],
        });
      }
    }
  });
  return marks;
}
