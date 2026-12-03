import {
  areaX,
  areaY,
  arrow,
  bandX,
  bandY,
  barX,
  barY,
  boxX,
  boxY,
  cell,
  crosshair,
  d3Curve,
  differenceY,
  dot,
  frame,
  linearRegressionX,
  linearRegressionY,
  lineX,
  lineY,
  link,
  rect,
  ruleX,
  ruleY,
  text,
  tickX,
  tickY,
  type ChartMark,
  type ChartValue,
} from "@tanstack/charts";
import {
  curveBasis,
  curveCardinal,
  curveCatmullRom,
  curveLinear,
  curveMonotoneX,
  curveMonotoneY,
  curveNatural,
  curveStep,
  curveStepAfter,
  curveStepBefore,
  type CurveFactory,
} from "d3-shape";
import { resolveData, fieldValues, type DataSources } from "./data";
import { createFormatter, parseFormat } from "./format";
import { emptyUsage, type AxisUsage } from "./scales";
import { resolvePaint } from "./theme";
import { isRecord, type RecordValue } from "./util";

export type DynamicMark = ChartMark<unknown, ChartValue, ChartValue>;
type MarkFactory = (data: readonly unknown[], options: RecordValue) => DynamicMark;
type DatalessFactory = (options: RecordValue) => DynamicMark;

interface MarkInfo {
  factory: MarkFactory | DatalessFactory;
  dataless?: boolean;
  /** Axis that needs a band scale. */
  band?: ("x" | "y")[];
  /** Curve orientation for smoothing; omitted when curves do not apply. */
  curve?: "x" | "y";
  /** Plain values (not rows) map onto this axis, as in `ruleY: { data: [70] }`. */
  primitive?: "x" | "y";
  defaults?: RecordValue;
  /** The mark paints the color scale (used for legends). */
  colored?: "line" | "fill";
}

const markRegistry: Record<string, MarkInfo> = {
  lineY: { factory: lineY, curve: "x", colored: "line", defaults: { strokeWidth: 2.25 } },
  lineX: { factory: lineX, curve: "y", colored: "line", defaults: { strokeWidth: 2.25 } },
  areaY: { factory: areaY, curve: "x", colored: "fill", defaults: { fillOpacity: 0.16 } },
  areaX: { factory: areaX, curve: "y", colored: "fill", defaults: { fillOpacity: 0.16 } },
  barY: { factory: barY, band: ["x"], colored: "fill", defaults: { radius: { end: 5 }, maxThickness: 72 } },
  barX: { factory: barX, band: ["y"], colored: "fill", defaults: { radius: { end: 5 }, maxThickness: 72 } },
  dot: {
    factory: dot,
    colored: "fill",
    defaults: { r: 4, fillOpacity: 0.85, stroke: "var(--goodcharts-surface)", strokeWidth: 1 },
  },
  cell: { factory: cell, band: ["x", "y"], colored: "fill", defaults: { radius: 3 } },
  rect: { factory: rect, colored: "fill" },
  boxY: { factory: boxY as unknown as MarkFactory, band: ["x"], colored: "fill" },
  boxX: { factory: boxX as unknown as MarkFactory, band: ["y"], colored: "fill" },
  differenceY: { factory: differenceY as unknown as MarkFactory, curve: "x" },
  linearRegressionY: { factory: linearRegressionY as unknown as MarkFactory, colored: "line" },
  linearRegressionX: { factory: linearRegressionX as unknown as MarkFactory, colored: "line" },
  ruleX: { factory: ruleX, primitive: "x" },
  ruleY: { factory: ruleY, primitive: "y" },
  tickX: { factory: tickX as unknown as MarkFactory, band: ["y"] },
  tickY: { factory: tickY as unknown as MarkFactory, band: ["x"] },
  bandX: { factory: bandX, primitive: "x", defaults: { fillOpacity: 0.08 } },
  bandY: { factory: bandY, primitive: "y", defaults: { fillOpacity: 0.08 } },
  text: { factory: text, defaults: { fontSize: 11 } },
  link: { factory: link as unknown as MarkFactory },
  arrow: { factory: arrow as unknown as MarkFactory },
  frame: { factory: frame, dataless: true },
  crosshair: { factory: crosshair, dataless: true },
};

export const markNames = Object.keys(markRegistry);

const curves: Record<string, CurveFactory | "smooth"> = {
  linear: curveLinear,
  smooth: "smooth",
  monotone: "smooth",
  monotoneX: curveMonotoneX,
  monotoneY: curveMonotoneY,
  step: curveStep,
  stepAfter: curveStepAfter,
  stepBefore: curveStepBefore,
  natural: curveNatural,
  basis: curveBasis,
  cardinal: curveCardinal,
  catmullRom: curveCatmullRom,
};

export const curveNames = Object.keys(curves);

const X_CHANNELS = ["x", "x1", "x2"];
const Y_CHANNELS = ["y", "y1", "y2"];
const COLOR_CHANNELS = ["color", "z"];
const PAINT_OPTIONS = ["fill", "stroke"];

/** A mark after GoodCharts normalization, before TanStack builds it. */
export interface MarkSpec {
  name: string;
  options: RecordValue;
  data?: readonly unknown[];
  /** A mark a preset already built (for example a polar container). */
  prebuilt?: DynamicMark;
  /** Color-scale values of a prebuilt mark, for legends. */
  colorValues?: unknown[];
}

export interface CompiledMarks {
  marks: DynamicMark[];
  usage: { x: AxisUsage; y: AxisUsage };
  /** Distinct values sent to the color scale, in first-seen order. */
  colorValues: unknown[];
  /** How colored marks paint, to choose legend swatches. */
  colorStyles: Set<"line" | "fill">;
}

export function parseMarkEntry(value: unknown, index: number): MarkSpec {
  if (!isRecord(value) || Object.keys(value).length !== 1) {
    throw new Error(`marks[${index}] must contain exactly one named mark.`);
  }
  const [name] = Object.keys(value);
  if (!markRegistry[name]) {
    throw new Error(`Unknown mark "${name}". Use one of: ${markNames.join(", ")}.`);
  }
  const options = value[name] ?? {};
  if (!isRecord(options)) {
    throw new Error(`${name} must contain an options mapping.`);
  }
  return { name, options };
}

function resolveCurve(value: unknown, orientation: "x" | "y" | undefined): unknown {
  const name = value ?? (orientation ? "smooth" : undefined);
  if (name === undefined) {
    return undefined;
  }
  if (typeof name !== "string" || !curves[name]) {
    throw new Error(`Unknown curve "${typeof name === "string" ? name : typeof name}". Use one of: ${curveNames.join(", ")}.`);
  }
  const curve = curves[name];
  if (curve === "smooth") {
    return d3Curve(orientation === "y" ? curveMonotoneY : curveMonotoneX);
  }
  return d3Curve(curve);
}

function channelValues(rows: readonly unknown[], channel: unknown): unknown[] {
  if (typeof channel === "string") {
    return fieldValues(rows, channel);
  }
  if (typeof channel === "number" || channel instanceof Date) {
    return [channel];
  }
  return [];
}

export function compileMarks(specs: readonly MarkSpec[], sources: DataSources): CompiledMarks {
  const usage = { x: emptyUsage(), y: emptyUsage() };
  const colorValues: unknown[] = [];
  const colorStyles = new Set<"line" | "fill">();

  const marks = specs.map((spec) => {
    if (spec.prebuilt) {
      if (spec.colorValues?.length) {
        colorValues.push(...spec.colorValues);
        colorStyles.add("fill");
      }
      return spec.prebuilt;
    }
    const info = markRegistry[spec.name];
    const { data: dataReference, curve, format, ...rawOptions } = spec.options;
    const options: RecordValue = { ...info.defaults, ...rawOptions };

    for (const paint of PAINT_OPTIONS) {
      const value = options[paint];
      if (value === undefined) {
        continue;
      }
      if (typeof value === "function") {
        continue; // Preset-provided per-row paint.
      }
      if (typeof value !== "string" || value.trim() === "") {
        throw new Error(`${spec.name}.${paint} must be a non-empty CSS color string.`);
      }
      options[paint] = resolvePaint(value);
    }

    if (info.curve || curve !== undefined) {
      const resolved = resolveCurve(curve, info.curve);
      if (resolved !== undefined) {
        options.curve = resolved;
      }
    }

    if (info.dataless) {
      return (info.factory as DatalessFactory)(options);
    }

    const rows = spec.data ?? resolveData(dataReference, sources, spec.name);

    if (format !== undefined) {
      if (spec.name !== "text" || typeof options.text !== "string") {
        throw new Error(`${spec.name}.format only applies to a text mark with a text field.`);
      }
      const formatter = createFormatter(parseFormat(format, `${spec.name}.format`) ?? { style: "auto" });
      const field = options.text;
      options.text = (row: unknown) => formatter(isRecord(row) ? row[field] : row);
    }

    for (const [axis, channels] of [["x", X_CHANNELS], ["y", Y_CHANNELS]] as const) {
      const scaleKey = axis === "x" ? "xScale" : "yScale";
      if (options[scaleKey] !== undefined && options[scaleKey] !== axis) {
        continue;
      }
      if (info.band?.includes(axis)) {
        usage[axis].band = true;
      }
      for (const channel of channels) {
        usage[axis].values.push(...channelValues(rows, options[channel]));
      }
      if (info.primitive === axis && options[axis] === undefined) {
        usage[axis].values.push(...rows.filter((row) => !isRecord(row)));
      }
    }

    if (info.colored && !options[info.colored === "line" ? "stroke" : "fill"]) {
      for (const channel of COLOR_CHANNELS) {
        if (typeof options[channel] === "string") {
          colorValues.push(...fieldValues(rows, options[channel]));
          colorStyles.add(info.colored);
          break;
        }
      }
    }

    return (info.factory as MarkFactory)(rows, options);
  });

  return {
    marks,
    usage,
    colorValues: [...new Set(colorValues.filter((value) => value !== null && value !== undefined))],
    colorStyles,
  };
}
