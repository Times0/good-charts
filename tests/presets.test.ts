import { describe, expect, test } from "bun:test";
import { createChartScene, type SceneNode } from "@tanstack/charts";
import { compileChartSource } from "../src/chart";

function flattenNodes(nodes: readonly SceneNode[]): SceneNode[] {
  return nodes.flatMap((node) => (
    node.kind === "group" ? [node, ...flattenNodes(node.children)] : [node]
  ));
}

function scene(source: string) {
  const chart = compileChartSource(source);
  return { chart, scene: createChartScene(chart.definition, { width: 640, height: chart.height }) };
}

const quarters = `
data:
  - {quarter: Q1, online: 10, retail: 7}
  - {quarter: Q2, online: 14, retail: 9}
`;

describe("chart types", () => {
  test("line charts fold several y fields into series with a legend", () => {
    const { chart, scene: s } = scene(`type: line\n${quarters}y: [online, retail]`);
    expect(chart.ariaLabel).toBe("Line chart of online, retail by quarter");
    expect(s.colors.domain).toEqual(["online", "retail"]);
    expect(chart.definition.color?.legend).toBeDefined();
    expect(chart.definition.focus).toBe("group-x");
  });

  test("guesses x and y fields when they are omitted", () => {
    const { scene: s } = scene(`type: bar\n${quarters}`);
    expect(s.colors.domain).toEqual(["online", "retail"]);
    expect(s.points).toHaveLength(4);
  });

  test("bar charts group series side by side unless stacked", () => {
    const grouped = scene(`type: bar\n${quarters}`).scene;
    const stacked = scene(`type: bar\nstacked: true\n${quarters}`).scene;
    const columns = (s: typeof grouped) => new Set(
      flattenNodes(s.nodes)
        .filter((node) => node.kind === "rect")
        .map((node) => ("x" in node ? Math.round(Number(node.x)) : 0)),
    ).size;
    expect(columns(grouped)).toBe(4);
    expect(columns(stacked)).toBe(2);
  });

  test("percent stacks default to a percent axis", () => {
    const { chart } = scene(`type: bar\nstacked: percent\n${quarters}`);
    const labels = flattenNodes(createChartScene(chart.definition, { width: 640, height: 300 }).nodes)
      .filter((node) => node.kind === "label")
      .map((node) => (node as { text?: string }).text);
    expect(labels).toContain("100%");
  });

  test("horizontal bars put categories on y and can be sorted with labels", () => {
    const { chart, scene: s } = scene(`
type: bar
horizontal: true
sort: desc
labels: true
data: [{lang: Go, n: 2}, {lang: TS, n: 9}]
`);
    expect(chart.definition.scales?.x?.grid).toBe(true);
    expect(s.points[0]?.yValue).toBe("TS");
    expect(flattenNodes(s.nodes).some((node) => node.kind === "label" && (node as { text?: string }).text === "9")).toBe(true);
  });

  test("area, scatter, histogram, heatmap, and box charts render", () => {
    const sources = [
      "type: area\ndata: [{d: 2024-01-01, v: 1}, {d: 2024-02-01, v: 3}]",
      "type: area\nstacked: true\ndata: [{d: 1, a: 1, b: 2}, {d: 2, a: 2, b: 1}]",
      "type: scatter\ndata: [{x: 1, y: 2, s: 5, n: A}, {x: 2, y: 3, s: 9, n: B}, {x: 3, y: 5, s: 1, n: C}]\nx: x\ny: y\nsize: s\nlabels: n\ntrend: true",
      "type: histogram\ndata: [{v: 1}, {v: 2}, {v: 2}, {v: 5}]\nbins: 3",
      "type: heatmap\nlabels: true\ndata: [{a: X, b: P, v: 1}, {a: Y, b: P, v: 3}, {a: X, b: Q, v: 2}]\nx: a\ny: b\nvalue: v",
      "type: box\ndata: [{g: A, v: 1}, {g: A, v: 4}, {g: A, v: 6}, {g: B, v: 2}, {g: B, v: 8}]\nx: g\ny: v",
    ];
    for (const source of sources) {
      const { scene: s } = scene(source);
      expect(flattenNodes(s.nodes).filter((node) => node.kind !== "group").length).toBeGreaterThan(2);
    }
  });

  test("pie and donut charts use polar arcs without axes", () => {
    for (const type of ["pie", "donut"]) {
      const { chart, scene: s } = scene(`type: ${type}\ndata: [{k: A, v: 2}, {k: B, v: 1}]`);
      expect(chart.definition.scales).toEqual({ x: null, y: null });
      expect(s.colors.domain).toEqual(["A", "B"]);
      expect(s.points).toHaveLength(2);
    }
  });

  test("annotations add reference lines, labels, and highlighted points", () => {
    const { scene: s } = scene(`
type: line
${quarters}
annotations:
  - {y: 12, label: Goal}
  - {x: Q2, label: Launch}
  - {x: Q1, y: 10, label: Start}
`);
    const nodes = flattenNodes(s.nodes);
    expect(nodes.filter((node) => node.kind === "rule").length).toBeGreaterThanOrEqual(2);
    const texts = nodes.filter((node) => node.kind === "label").map((node) => (node as { text?: string }).text);
    for (const label of ["Goal", "Launch", "Start"]) {
      expect(texts).toContain(label);
    }
  });

  test("presets accept extra marks", () => {
    const { chart } = scene(`type: line\n${quarters}y: online\nmarks:\n  - ruleY: {data: [5]}`);
    expect(chart.definition.marks.length).toBe(3);
  });

  test.each([
    ["unknown types", "type: radar\ndata: [{a: 1}]", "Unknown type \"radar\""],
    ["missing values", "type: line\ndata: [{a: x}, {a: y}]", "needs a numeric y field"],
    ["bad stacks", `type: bar\nstacked: sideways\n${quarters}`, "stacked must be true, false, or percent"],
    ["horizontal lines", `type: line\nhorizontal: true\n${quarters}`, "horizontal only applies"],
    ["series with many y", `type: line\nseries: quarter\n${quarters}y: [online, retail]`, "either series or several y fields"],
    ["bad annotations", `type: line\n${quarters}annotations: [{label: x}]`, "needs x, y, or both"],
  ])("reports %s", (_name, source, message) => {
    expect(() => compileChartSource(source)).toThrow(message);
  });
});
