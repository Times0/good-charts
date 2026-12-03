import { group } from "@tanstack/charts/group";
import { pie, polar, radialArc } from "@tanstack/charts/polar";
import { stack } from "@tanstack/charts/stack";
import { binX } from "@tanstack/charts/transform/bin";
import { fieldValues, firstRecord, parseDataSources, resolveData, type Row } from "./data";
import type { ChartOptions } from "./index";
import type { DynamicMark, MarkSpec } from "./marks";
import { palette, resolvePaint, tint } from "./theme";
import { fieldList, isRecord, optionalBoolean, optionalNumber, unique, type RecordValue } from "./util";

export const chartTypes = ["line", "area", "bar", "scatter", "pie", "donut", "histogram", "heatmap", "box"] as const;
export type ChartType = (typeof chartTypes)[number];

/** Root keys that only presets read; compileChart ignores them. */
export const PRESET_KEYS = [
  "type",
  "series",
  "value",
  "label",
  "stacked",
  "horizontal",
  "points",
  "curve",
  "labels",
  "trend",
  "size",
  "bins",
  "sort",
];

const SERIES = "__series";
const VALUE = "__value";

interface AxisInput {
  fields: string[];
  /** Axis options with the field removed, ready for compileChart. */
  axis: RecordValue | null | false | undefined;
}

function splitAxis(value: unknown, name: string): AxisInput {
  if (value === undefined || value === null || value === false) {
    return { fields: [], axis: value };
  }
  if (typeof value === "string" || Array.isArray(value)) {
    return { fields: fieldList(value, name), axis: undefined };
  }
  if (!isRecord(value)) {
    throw new Error(`${name} must be a field name, a list of fields, or a mapping with field.`);
  }
  const { field, fields, ...axis } = value;
  return { fields: fieldList(fields ?? field, `${name}.field`), axis };
}

function requireField(fields: string[], name: string, type: string): string {
  if (fields.length !== 1) {
    throw new Error(`type: ${type} needs exactly one ${name} field.`);
  }
  return fields[0];
}

interface GuessedFields {
  /** First text column, else the first column. */
  label?: string;
  /** Numeric columns other than the label. */
  numeric: string[];
  /** Every numeric column. */
  allNumeric: string[];
}

function guessFields(rows: readonly unknown[]): GuessedFields {
  const row = firstRecord(rows);
  if (!row) {
    return { numeric: [], allNumeric: [] };
  }
  const keys = Object.keys(row);
  const numeric = keys.filter((key) => rows.every((entry) => {
    const value = isRecord(entry) ? entry[key] : undefined;
    return value === null || value === undefined || typeof value === "number";
  }) && rows.some((entry) => isRecord(entry) && typeof entry[key] === "number"));
  const label = keys.find((key) => !numeric.includes(key)) ?? keys[0];
  return { label, numeric: numeric.filter((key) => key !== label), allNumeric: numeric };
}

function title(type: string): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

/** Turns wide rows (one column per series) into long rows with __series/__value. */
function foldRows(rows: readonly unknown[], fields: string[]): Row[] {
  return fields.flatMap((field) => rows.filter(isRecord).map((row) => ({
    ...row,
    [SERIES]: field,
    [VALUE]: row[field] ?? null,
  })));
}

function parseStack(value: unknown): false | "stack" | "percent" {
  if (value === undefined || value === false) {
    return false;
  }
  if (value === true) {
    return "stack";
  }
  if (value === "percent") {
    return "percent";
  }
  throw new Error("stacked must be true, false, or percent.");
}

export interface PresetResult {
  root: RecordValue;
  options: ChartOptions;
}

export function expandPreset(input: RecordValue): PresetResult {
  const type = input.type;
  if (typeof type !== "string" || !chartTypes.includes(type as ChartType)) {
    throw new Error(`Unknown type "${String(type)}". Use one of: ${chartTypes.join(", ")}.`);
  }
  if (input.marks !== undefined && !Array.isArray(input.marks)) {
    throw new Error("marks must be a list of named marks.");
  }

  const sources = parseDataSources(input.data);
  const rows = resolveData(undefined, sources, `type: ${type}`);
  const guessed = guessFields(rows);
  const x = splitAxis(input.x, "x");
  const y = splitAxis(input.y, "y");
  const series = input.series === undefined ? undefined : fieldList(input.series, "series")[0];
  const root: RecordValue = { ...input, data: rows };
  for (const key of PRESET_KEYS) {
    delete root[key];
  }
  root.x = x.axis;
  root.y = y.axis;

  const presetType = type as ChartType;
  if (presetType === "pie" || presetType === "donut") {
    return expandPie(presetType, input, root, rows, guessed, x, y);
  }

  const horizontal = optionalBoolean(input.horizontal, "horizontal") ?? false;
  if (horizontal && presetType !== "bar" && presetType !== "box") {
    throw new Error("horizontal only applies to bar and box charts.");
  }
  // In horizontal charts the category lives on y and the value on x.
  const categoryAxis = horizontal ? y : x;
  const valueAxis = horizontal ? x : y;
  const categoryName = horizontal ? "y" : "x";
  const valueName = horizontal ? "x" : "y";

  if (presetType === "histogram") {
    return expandHistogram(input, root, rows, guessed, x);
  }

  const category = categoryAxis.fields.length > 0
    ? requireField(categoryAxis.fields, categoryName, type)
    : guessed.label;
  if (!category) {
    throw new Error(`type: ${type} needs an ${categoryName} field.`);
  }

  if (presetType === "heatmap") {
    return expandHeatmap(input, root, rows, guessed, x, y);
  }

  const valueFields = valueAxis.fields.length > 0
    ? valueAxis.fields
    : guessed.numeric.filter((field) => field !== category && field !== series);
  if (valueFields.length === 0) {
    throw new Error(`type: ${type} needs a numeric ${valueName} field.`);
  }
  if (series && valueFields.length > 1) {
    throw new Error("Use either series or several y fields, not both.");
  }

  const wide = valueFields.length > 1;
  let data: readonly unknown[] = wide ? foldRows(rows, valueFields) : rows;
  const value = wide ? VALUE : valueFields[0];
  const seriesField = wide ? SERIES : series;
  const seriesCount = seriesField ? unique(fieldValues(data, seriesField)).length : 1;

  const sort = input.sort;
  if (sort !== undefined) {
    if (sort !== "asc" && sort !== "desc") {
      throw new Error("sort must be asc or desc.");
    }
    if (seriesField) {
      throw new Error("sort only applies to a single series.");
    }
    data = [...data].sort((a, b) => {
      const left = isRecord(a) && typeof a[value] === "number" ? a[value] : 0;
      const right = isRecord(b) && typeof b[value] === "number" ? b[value] : 0;
      return sort === "asc" ? left - right : right - left;
    });
  }

  const channels: RecordValue = {
    data,
    [categoryName]: category,
    [valueName]: value,
    ...(seriesField ? { z: seriesField, color: seriesField } : {}),
  };
  const ariaLabel = `${title(type)} chart of ${valueFields.join(", ")} by ${category}`;
  const marks: MarkSpec[] = [];
  const options: ChartOptions = { ariaLabel, presetMarks: marks };
  const stacked = parseStack(input.stacked);
  const curve = input.curve;
  const labelsOn = presetType === "scatter" ? false : optionalBoolean(input.labels, "labels") ?? false;

  const pointRows = seriesCount > 0 ? data.length / seriesCount : data.length;
  const points = optionalBoolean(input.points, "points") ?? pointRows <= 16;

  switch (presetType) {
    case "line": {
      marks.push({ name: "crosshair", options: { x: true, y: false } });
      marks.push({ name: "lineY", options: { ...channels, points, ...(curve !== undefined ? { curve } : {}) } });
      break;
    }
    case "area": {
      marks.push({ name: "crosshair", options: { x: true, y: false } });
      if (stacked) {
        marks.push({
          name: "areaY",
          options: {
            ...channels,
            fillOpacity: 0.78,
            ...(stacked === "percent" ? { layout: stack({ offset: "normalize" }) } : {}),
            ...(curve !== undefined ? { curve } : {}),
          },
        });
      } else {
        const single = !seriesField && !input.colors && !input.color;
        const { [valueName]: _value, ...areaChannels } = channels;
        marks.push({
          name: "areaY",
          options: {
            ...areaChannels,
            y1: 0,
            y2: value,
            fillOpacity: single ? 1 : 0.1,
            ...(single ? { fill: "url(#goodcharts-area)" } : {}),
            ...(curve !== undefined ? { curve } : {}),
          },
        });
        marks.push({ name: "lineY", options: { ...channels, points, ...(curve !== undefined ? { curve } : {}) } });
        if (single) {
          options.definition = {
            gradients: [{
              id: "goodcharts-area",
              x1: 0,
              y1: 1,
              x2: 0,
              y2: 0,
              stops: [
                { offset: 0, color: palette[0], opacity: 0.02 },
                { offset: 1, color: palette[0], opacity: 0.32 },
              ],
            }],
          };
        }
      }
      break;
    }
    case "bar": {
      const mark = horizontal ? "barX" : "barY";
      const layout = stacked === "percent"
        ? stack({ offset: "normalize" })
        : !stacked && seriesField ? group({ padding: 0.12 }) : undefined;
      marks.push({ name: mark, options: { ...channels, ...(layout ? { layout } : {}) } });
      if (labelsOn) {
        if (stacked || seriesField) {
          throw new Error("labels only apply to a single-series, unstacked bar chart.");
        }
        marks.push({
          name: "text",
          options: {
            ...channels,
            text: value,
            format: (isRecord(valueAxis.axis) ? valueAxis.axis.format : undefined) ?? "auto",
            ...(horizontal ? { anchor: "start", dx: 6 } : { dy: -9 }),
            fontWeight: 600,
          },
        });
      }
      break;
    }
    case "scatter": {
      const size = input.size === undefined ? undefined : fieldList(input.size, "size")[0];
      let scatterData = data;
      if (size) {
        const sizes = fieldValues(data, size).filter((entry): entry is number => typeof entry === "number");
        const max = Math.max(...sizes.map(Math.abs), 1e-9);
        scatterData = data.map((row) => (isRecord(row)
          ? { ...row, __r: 3 + 13 * Math.sqrt(Math.abs(typeof row[size] === "number" ? row[size] : 0) / max) }
          : row));
      }
      marks.push({
        name: "dot",
        options: { ...channels, data: scatterData, ...(size ? { r: "__r", fillOpacity: 0.7 } : {}) },
      });
      if (optionalBoolean(input.trend, "trend")) {
        marks.push({
          name: "linearRegressionY",
          options: { ...channels, ci: 0, ...(seriesField ? {} : { stroke: "muted" }), strokeDasharray: "5 4" },
        });
      }
      if (input.labels !== undefined && typeof input.labels !== "string") {
        throw new Error("labels on a scatter chart must name the field to print beside each dot.");
      }
      if (typeof input.labels === "string") {
        marks.push({ name: "text", options: { ...channels, data: scatterData, text: input.labels, dy: size ? -20 : -12, fill: "muted" } });
      }
      break;
    }
    case "box": {
      marks.push({
        name: horizontal ? "boxX" : "boxY",
        options: { ...channels, fillOpacity: 0.35, ...(seriesField ? {} : { fill: "color-1", stroke: "color-1" }) },
      });
      break;
    }
    default:
      break;
  }

  if (stacked === "percent") {
    const axisSpec = isRecord(root[valueName]) ? root[valueName] : {};
    root[valueName] = { format: "percent", ...axisSpec };
  }
  if (stacked && presetType !== "bar" && presetType !== "area") {
    throw new Error("stacked only applies to bar and area charts.");
  }
  return { root, options };
}

function expandHistogram(
  input: RecordValue,
  root: RecordValue,
  rows: readonly unknown[],
  guessed: GuessedFields,
  x: AxisInput,
): PresetResult {
  const field = x.fields.length > 0 ? requireField(x.fields, "x", "histogram") : guessed.allNumeric[0];
  if (!field) {
    throw new Error("type: histogram needs a numeric x field.");
  }
  const bins = optionalNumber(input.bins, "bins");
  const binned = binX(rows.filter(isRecord), {
    value: (row) => (typeof row[field] === "number" ? row[field] : null), ...(bins !== undefined ? { thresholds: bins } : {}) })
    .map((bin) => ({ x1: bin.x1, x2: bin.x2, base: 0, count: bin.value, id: `${bin.x1}-${bin.x2}` }));
  const axisSpec = isRecord(root.y) ? root.y : {};
  root.y = { label: "Count", ...axisSpec };
  return {
    root,
    options: {
      ariaLabel: `Histogram of ${field}`,
      presetMarks: [{
        name: "rect",
        options: { data: binned, x1: "x1", x2: "x2", y1: "base", y2: "count", inset: 1, radius: 3 },
      }],
    },
  };
}

function expandHeatmap(
  input: RecordValue,
  root: RecordValue,
  rows: readonly unknown[],
  guessed: GuessedFields,
  x: AxisInput,
  y: AxisInput,
): PresetResult {
  const xField = x.fields.length > 0 ? requireField(x.fields, "x", "heatmap") : guessed.label;
  const yField = y.fields.length > 0 ? requireField(y.fields, "y", "heatmap") : undefined;
  const valueField = input.value === undefined
    ? guessed.numeric.find((field) => field !== xField && field !== yField)
    : fieldList(input.value, "value")[0];
  if (!xField || !yField || !valueField) {
    throw new Error("type: heatmap needs x, y, and value fields.");
  }

  const values = fieldValues(rows, valueField).filter((entry): entry is number => typeof entry === "number");
  const min = Math.min(...values);
  const max = Math.max(...values);
  const base = resolvePaint(typeof input.colors === "string" ? input.colors : palette[0]);
  delete root.colors;
  const ramp = (entry: unknown) => {
    const number = typeof entry === "number" ? entry : Number(entry);
    if (!Number.isFinite(number)) {
      return "transparent";
    }
    const ratio = max === min ? 1 : (number - min) / (max - min);
    return tint(base, 0.1 + 0.9 * ratio);
  };

  const marks: MarkSpec[] = [{
    name: "cell",
    options: { data: rows, x: xField, y: yField, color: valueField, inset: 1.5 },
  }];
  if (optionalBoolean(input.labels, "labels")) {
    marks.push({
      name: "text",
      options: {
        data: rows,
        x: xField,
        y: yField,
        text: valueField,
        format: "auto",
        fill: (row: unknown) => {
          const number = isRecord(row) ? Number(row[valueField]) : NaN;
          const ratio = max === min ? 1 : (number - min) / (max - min);
          return ratio > 0.55 ? "#ffffff" : "currentColor";
        },
        fontWeight: 600,
      },
    });
  }

  return {
    root: { ...root, legend: root.legend ?? true },
    options: {
      ariaLabel: `Heatmap of ${valueField} by ${xField} and ${yField}`,
      presetMarks: marks,
      color: {
        resolver: {
          id: "goodcharts-sequential",
          resolve: () => ({
            type: "sequential",
            kind: "continuous",
            domain: [min, max],
            range: [ramp(min), ramp(max)],
            map: ramp,
          }),
        },
      },
      axisDefaults: { x: { grid: false, axis: { line: false } }, y: { grid: false, axis: { line: false } } },
    },
  };
}

function expandPie(
  type: "pie" | "donut",
  input: RecordValue,
  root: RecordValue,
  rows: readonly unknown[],
  guessed: GuessedFields,
  x: AxisInput,
  y: AxisInput,
): PresetResult {
  const label = input.label === undefined
    ? x.fields[0] ?? guessed.label
    : fieldList(input.label, "label")[0];
  const value = input.value === undefined
    ? y.fields[0] ?? guessed.numeric.find((field) => field !== label)
    : fieldList(input.value, "value")[0];
  if (!label || !value) {
    throw new Error(`type: ${type} needs a label field and a numeric value field.`);
  }
  const records = rows.filter(isRecord).filter((row) => typeof row[value] === "number" && row[value] >= 0);
  const slices = pie(records, { value: (row) => row[value] as number, gapAngle: 0.012 });
  const labels = unique(records.map((row) => row[label]));
  const arc = radialArc(slices, {
    key: (slice) => String(slice[label]),
    color: (slice) => String(slice[label]),
    innerRadius: type === "donut" ? ({ radius }: { radius: number }) => radius * 0.62 : 0,
    cornerRadius: 3,
    stroke: "var(--goodcharts-surface)",
    strokeWidth: 1,
  });
  const mark = polar({
    inset: 6,
    radiusRatio: 0.92,
    marks: [arc],
    scales: { angle: null, radius: null },
  }) as unknown as DynamicMark;

  delete root.x;
  delete root.y;
  return {
    root: { ...root, legend: root.legend ?? true },
    options: {
      ariaLabel: `${title(type)} chart of ${value} by ${label}`,
      height: 280,
      presetMarks: [{ name: "polar", options: {}, prebuilt: mark, colorValues: labels }],
      noAxes: true,
    },
  };
}
