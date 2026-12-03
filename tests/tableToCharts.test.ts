import { describe, expect, test } from "bun:test";
import { createChartScene } from "@tanstack/charts";
import { compileChartInput } from "../src/chart";
import { tableMatrixToChartInput } from "../src/tableToCharts";

describe("tableMatrixToChartInput", () => {
  test("turns numeric columns into one multi-series line chart for ordered labels", () => {
    const input = tableMatrixToChartInput({
      headers: ["Year", "Optimistic", "Normal", "Pessimistic"],
      rows: [
        ["2026", "1.4", "1.4", "1.4"],
        ["2046", "1.7", "1.9", "2.2"],
        ["2076", "1.9", "2.4", "3.2"],
      ],
    });

    expect(input).toMatchObject({
      type: "line",
      ariaLabel: "Line chart of Optimistic, Normal, Pessimistic by Year",
      x: { field: "Year", label: "Year" },
      y: { fields: ["Optimistic", "Normal", "Pessimistic"] },
    });
    expect(input?.data).toEqual([
      { Year: 2026, Optimistic: 1.4, Normal: 1.4, Pessimistic: 1.4 },
      { Year: 2046, Optimistic: 1.7, Normal: 1.9, Pessimistic: 2.2 },
      { Year: 2076, Optimistic: 1.9, Normal: 2.4, Pessimistic: 3.2 },
    ]);

    const chart = compileChartInput(input);
    expect(chart.ariaLabel).toBe("Line chart of Optimistic, Normal, Pessimistic by Year");
    const scene = createChartScene(chart.definition, { width: 640, height: chart.height });
    expect(scene.points).toHaveLength(9);
    expect(scene.colors.domain).toEqual(["Optimistic", "Normal", "Pessimistic"]);
  });

  test("uses a bar chart for a short list of categories", () => {
    const input = tableMatrixToChartInput({
      headers: ["Fruit", "Sold"],
      rows: [["Apples", "12"], ["Pears", "7"], ["Plums", "9"]],
    });
    expect(input?.type).toBe("bar");
    const chart = compileChartInput(input);
    const scene = createChartScene(chart.definition, { width: 640, height: chart.height });
    expect(scene.points.map((point) => point.yValue)).toEqual([12, 7, 9]);
  });

  test("strips thousands separators, currency, and percent signs", () => {
    const input = tableMatrixToChartInput({
      headers: ["Year", "Population", "Share"],
      rows: [
        ["2026", "$1,200", "12%"],
        ["2046", "1,700", "15%"],
      ],
    });
    expect(input?.data).toEqual([
      { Year: 2026, Population: 1200, Share: 0.12 },
      { Year: 2046, Population: 1700, Share: 0.15 },
    ]);
  });

  test("skips columns without two numeric cells and keeps gaps", () => {
    const input = tableMatrixToChartInput({
      headers: ["Year", "Note", "Value"],
      rows: [
        ["2026", "start", "1.4"],
        ["2046", "middle", ""],
        ["2076", "end", "1.9"],
      ],
    });
    expect(input?.data).toEqual([
      { Year: 2026, Value: 1.4 },
      { Year: 2046, Value: null },
      { Year: 2076, Value: 1.9 },
    ]);
    expect(() => compileChartInput(input)).not.toThrow();
  });

  test.each([
    {
      headers: ["Name", "Role"],
      rows: [["Ada", "Engineer"], ["Grace", "Admiral"]],
    },
    {
      headers: ["Year", "Value"],
      rows: [["2026", "1.4"]],
    },
    {
      headers: ["Year"],
      rows: [["2026"], ["2046"]],
    },
  ])("returns null for unsuitable tables", (matrix) => {
    expect(tableMatrixToChartInput(matrix)).toBeNull();
  });
});
