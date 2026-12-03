import { isDateString } from "./engine/data";

export interface TableMatrix {
  headers: readonly string[];
  rows: readonly (readonly string[])[];
}

function parseNumber(raw: string): number | null {
  const trimmed = raw.trim().replace(/[,\s]/g, "").replace(/^[$€£¥]/, "");
  if (trimmed === "") {
    return null;
  }
  const percent = trimmed.endsWith("%");
  const value = Number(percent ? trimmed.slice(0, -1) : trimmed);
  if (!Number.isFinite(value)) {
    return null;
  }
  return percent ? value / 100 : value;
}

/**
 * Builds a GoodCharts `type:` input from a Markdown table. The first column is the
 * category; every mostly-numeric column becomes a series. Ordered labels (dates,
 * numbers, or long tables) become a line chart, short category lists a bar chart.
 */
export function tableMatrixToChartInput({ headers, rows }: TableMatrix): Record<string, unknown> | null {
  if (headers.length < 2 || rows.length < 2) {
    return null;
  }

  const labels = rows.map((row) => (row[0] ?? "").trim());
  if (labels.some((label) => label === "")) {
    return null;
  }

  const category = (headers[0] ?? "").trim() || "Category";
  const series: { name: string; values: (number | null)[]; percent: boolean }[] = [];
  for (let column = 1; column < headers.length; column += 1) {
    const name = (headers[column] ?? "").trim();
    if (name === "" || name === category || series.some((entry) => entry.name === name)) {
      continue;
    }
    const cells = rows.map((row) => row[column] ?? "");
    const values = cells.map(parseNumber);
    if (values.filter((value) => value !== null).length < 2) {
      continue;
    }
    series.push({ name, values, percent: cells.some((cell) => cell.trim().endsWith("%")) });
  }
  if (series.length === 0) {
    return null;
  }

  const numericLabels = labels.map(parseNumber);
  const labelsAreNumbers = numericLabels.every((value) => value !== null);
  const labelsAreDates = labels.every(isDateString);
  const ordered = labelsAreNumbers || labelsAreDates || rows.length > 12;
  const type = ordered ? "line" : "bar";

  const data = labels.map((label, rowIndex) => {
    const row: Record<string, unknown> = {
      [category]: labelsAreNumbers ? numericLabels[rowIndex] : label,
    };
    for (const entry of series) {
      row[entry.name] = entry.values[rowIndex];
    }
    return row;
  });

  const names = series.map((entry) => entry.name);
  return {
    type,
    ariaLabel: `${type === "line" ? "Line" : "Bar"} chart of ${names.join(", ")} by ${category}`,
    data,
    x: { field: category, label: category },
    y: {
      fields: names,
      ...(series.every((entry) => entry.percent) ? { format: "percent" } : {}),
    },
  };
}

function cellText(cell: Element): string {
  return (cell.textContent ?? "").trim();
}

function htmlTableToMatrix(table: HTMLTableElement): TableMatrix {
  const headerCells = Array.from(table.querySelectorAll("thead th, thead td"));
  const bodyRowEls = Array.from(table.querySelectorAll("tbody tr"));

  let headers: string[];
  let rowEls: Element[];

  if (headerCells.length > 0) {
    headers = headerCells.map(cellText);
    rowEls = bodyRowEls;
  } else {
    const allRows = Array.from(table.querySelectorAll("tr"));
    const [firstRow, ...restRows] = allRows;
    headers = firstRow ? Array.from(firstRow.querySelectorAll("th, td")).map(cellText) : [];
    rowEls = restRows;
  }

  const rows = rowEls.map((rowEl) => Array.from(rowEl.querySelectorAll("th, td")).map(cellText));

  return { headers, rows };
}

export function htmlTableToChartInput(table: HTMLTableElement): Record<string, unknown> | null {
  return tableMatrixToChartInput(htmlTableToMatrix(table));
}
