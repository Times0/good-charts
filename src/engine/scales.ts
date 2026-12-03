import type { ChartPositionScaleOptions } from "@tanstack/charts";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { scalePoint } from "@tanstack/charts/scales/point";
import { scaleUtc } from "@tanstack/charts/scales/time";
import { autoFormat, categoryFormat, createFormatter, parseFormat, type Formatter } from "./format";
import { isDateString } from "./data";
import { isRecord, optionalBoolean, optionalNumber, optionalText, type RecordValue } from "./util";

export type ScaleKind = "linear" | "band" | "point" | "time";
export type AxisName = "x" | "y";

const SCALE_ALIASES: Record<string, ScaleKind> = {
  linear: "linear",
  band: "band",
  point: "point",
  time: "time",
  utc: "time",
};

/** What the marks bound to an axis put on it. */
export interface AxisUsage {
  values: unknown[];
  /** True when a mark needs bandwidth (bars, cells, boxes) on this axis. */
  band: boolean;
}

export function emptyUsage(): AxisUsage {
  return { values: [], band: false };
}

/** GoodCharts axis keys; anything else is passed to TanStack untouched. */
const AXIS_KEYS = new Set([
  "scale",
  "field",
  "label",
  "format",
  "min",
  "max",
  "zero",
  "ticks",
  "grid",
  "nice",
  "hidden",
  "reverse",
  "side",
  "rotate",
  "padding",
  "axis",
]);

export function normalizeAxisSpec(value: unknown, axis: string): RecordValue | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (value === false) {
    return { hidden: true };
  }
  if (!isRecord(value)) {
    throw new Error(`${axis} must be an options mapping, false, or null.`);
  }
  return value;
}

export function inferScaleKind(spec: RecordValue | undefined, usage: AxisUsage, axis: string): ScaleKind {
  if (spec?.scale !== undefined) {
    if (typeof spec.scale !== "string" || !SCALE_ALIASES[spec.scale]) {
      throw new Error(`Unknown scale "${typeof spec.scale === "string" ? spec.scale : typeof spec.scale}". Use linear, band, point, or time.`);
    }
    return SCALE_ALIASES[spec.scale];
  }
  const present = usage.values.filter((value) => value !== null && value !== undefined && value !== "");
  if (usage.band) {
    return "band";
  }
  if (present.length === 0) {
    return "linear";
  }
  if (present.every((value) => value instanceof Date || isDateString(value))) {
    return "time";
  }
  if (present.every((value) => typeof value === "number")) {
    return "linear";
  }
  if (present.some((value) => typeof value === "number" || value instanceof Date)
    && present.some((value) => typeof value === "string")) {
    throw new Error(`${axis} mixes numbers and text; quote every value or use numbers only.`);
  }
  return "point";
}

function extent(values: unknown[]): [number, number] | undefined {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    const number = value instanceof Date ? value.getTime() : typeof value === "number" ? value : NaN;
    if (Number.isFinite(number)) {
      min = Math.min(min, number);
      max = Math.max(max, number);
    }
  }
  return min <= max ? [min, max] : undefined;
}

function boundValue(value: unknown, name: string, kind: ScaleKind): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (kind === "time" && (value instanceof Date || isDateString(value))) {
    return new Date(value instanceof Date ? value : `${value}`).getTime();
  }
  return optionalNumber(value, name);
}

function createScale(spec: RecordValue, kind: ScaleKind, usage: AxisUsage, axis: string): ChartPositionScaleOptions["scale"] {
  if (kind === "band" || kind === "point") {
    if (spec.min !== undefined || spec.max !== undefined || spec.zero !== undefined) {
      throw new Error(`${axis}.min, max, and zero only apply to linear or time scales.`);
    }
    const padding = optionalNumber(spec.padding, `${axis}.padding`);
    if (kind === "band") {
      const value = padding ?? 0.3;
      return () => scaleBand().padding(value);
    }
    return padding === undefined ? scalePoint : () => scalePoint().padding(padding);
  }

  const min = boundValue(spec.min, `${axis}.min`, kind);
  const max = boundValue(spec.max, `${axis}.max`, kind);
  const zero = optionalBoolean(spec.zero, `${axis}.zero`);
  if (min === undefined && max === undefined && !zero) {
    return kind === "time" ? scaleUtc : scaleLinear;
  }

  const [dataMin, dataMax] = extent(usage.values) ?? [0, 1];
  let lower = min ?? dataMin;
  let upper = max ?? dataMax;
  if (zero) {
    lower = Math.min(lower, 0);
    upper = Math.max(upper, 0);
  }
  if (lower === upper) {
    upper = lower + 1;
  }
  if (kind === "time") {
    const domain = [new Date(lower), new Date(upper)];
    return scaleUtc().domain(domain);
  }
  return scaleLinear().domain([lower, upper]);
}

export interface AxisDefaults {
  grid: boolean;
  /** Value axes hide their baseline; category axes keep it. */
  line: boolean;
  format?: Formatter;
}

export interface CompiledAxis {
  options: ChartPositionScaleOptions;
  format: Formatter;
}

export function compileAxis(
  spec: RecordValue,
  axis: AxisName,
  kind: ScaleKind,
  usage: AxisUsage,
  defaults: AxisDefaults,
): CompiledAxis {
  const passthrough: RecordValue = {};
  for (const [key, value] of Object.entries(spec)) {
    if (!AXIS_KEYS.has(key)) {
      passthrough[key] = value;
    }
  }

  const formatSpec = parseFormat(spec.format, `${axis}.format`);
  const hasDates = usage.values.some((value) => value instanceof Date);
  const format = formatSpec
    ? createFormatter(formatSpec)
    : defaults.format ?? (
      axis === "x" && kind === "linear" ? categoryFormat(usage.values)
        : kind === "linear" || hasDates ? autoFormat
          : categoryFormat(usage.values)
    );

  const label = optionalText(spec.label, `${axis}.label`);
  const tickCount = optionalNumber(spec.ticks, `${axis}.ticks`);
  const rotate = optionalNumber(spec.rotate, `${axis}.rotate`);
  const hidden = optionalBoolean(spec.hidden, `${axis}.hidden`);
  const grid = spec.grid ?? defaults.grid;
  const userAxis = spec.axis;
  if (userAxis !== undefined && userAxis !== false && !isRecord(userAxis)) {
    throw new Error(`${axis}.axis must be a mapping or false.`);
  }

  // Whole-number categories such as years should not get fractional ticks.
  const integers = kind === "linear" && !formatSpec && tickCount === undefined
    ? [...new Set(usage.values.filter((value): value is number => typeof value === "number"))]
    : [];
  const tickValues = integers.length >= 2 && integers.length <= 12 && integers.every((value) => Number.isInteger(value) && value >= 1000 && value <= 2999)
    ? integers.sort((a, b) => a - b)
    : undefined;

  // Time scales already produce calendar-aware tick labels.
  const tickFormat = formatSpec || kind !== "time" ? format : undefined;
  const axisOptions = hidden || userAxis === false
    ? false
    : {
        line: defaults.line ? { strokeOpacity: 0.9 } : false,
        ...(label ? { label } : {}),
        ...(isRecord(userAxis) ? userAxis : {}),
        ticks: {
          size: 0,
          padding: 8,
          ...(tickCount !== undefined ? { count: tickCount } : {}),
          ...(tickValues ? { values: tickValues } : {}),
          ...(tickFormat ? { format: tickFormat } : {}),
          ...(isRecord(userAxis) && isRecord(userAxis.ticks) ? userAxis.ticks : {}),
        },
        ...(rotate !== undefined ? { tickLabels: { rotate, ...(isRecord(userAxis) && isRecord(userAxis.tickLabels) ? userAxis.tickLabels : {}) } } : {}),
      };

  const options = {
    ...passthrough,
    scale: createScale(spec, kind, usage, axis),
    nice: spec.nice ?? ((kind === "linear" && !tickValues) || kind === "time" ? true : undefined),
    grid,
    axis: axisOptions,
    ...(spec.reverse !== undefined ? { reverse: optionalBoolean(spec.reverse, `${axis}.reverse`) } : {}),
    ...(spec.side !== undefined ? { side: spec.side } : {}),
  } as ChartPositionScaleOptions;

  if (options.nice === undefined) {
    delete options.nice;
  }

  return { options, format };
}
