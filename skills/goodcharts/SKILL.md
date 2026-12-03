---
name: goodcharts
description: Create or edit GoodCharts chart blocks and chart-ready Markdown tables in Obsidian notes. Use when a note needs a line, area, bar, scatter, pie, donut, histogram, heatmap, or box chart, or custom TanStack-style marks, rendered by the GoodCharts plugin. Not for generic TanStack Charts application code.
---

# GoodCharts

GoodCharts renders fenced `goodcharts` YAML blocks as interactive charts that follow the
user's Obsidian theme (light, dark, and community themes). Edit only the block you were
asked about and preserve the rest of the note.

## Fastest path: pick a `type`

```goodcharts
type: line
title: Weekly activation
data:
  - {week: Week 1, actual: 64, target: 60}
  - {week: Week 2, actual: 71, target: 65}
  - {week: Week 3, actual: 78, target: 70}
x: week
y: [actual, target]
```

That's a complete chart. Scales, colors, legend, grid, tooltips, and number formats are
automatic.

| type | Use it to | Key options |
| --- | --- | --- |
| `line` | show change over time or ordered steps | `y: [a, b]` or `series`, `points`, `curve` |
| `area` | show volume over time | `stacked: true` or `percent` |
| `bar` | compare categories | `stacked: true` or `percent`, `horizontal: true`, `sort: desc`, `labels: true` |
| `scatter` | show a relationship between two numbers | `size: field`, `labels: field`, `trend: true` |
| `pie` / `donut` | show parts of a whole (≤ 6 slices) | `label: field`, `value: field` |
| `histogram` | show a distribution of one number | `x: field`, `bins: 10` |
| `heatmap` | show a value across two categories | `x`, `y`, `value`, `labels: true` |
| `box` | compare distributions across groups | `x: group`, `y: value` |

### Fields

- `x`: the category or time field. `y`: one numeric field or a list of fields. Each listed
  field becomes a series named after the field, so name fields the way the legend should read.
- `series: field`: use this instead of a `y` list when the data is long, with one row per
  series per x value.
- If `x`/`y` are omitted, GoodCharts guesses: the first text column becomes x, and every
  numeric column becomes a series.
- ISO dates (`2024-03`, `2024-03-15`, `2024-03-15T10:00`) become a real time axis.
  Plain years (`2024`) stay numbers and are labeled without separators.

### Data

Data can be YAML rows, or a CSV block, which is the shortest way to write a lot of data:

```goodcharts
type: bar
title: Sales by quarter
data: |
  quarter,online,retail
  Q1,10,7
  Q2,14,9
  Q3,12,13
stacked: true
```

CSV cells parse numbers, `12%` (→ 0.12), and quoted text with commas.

## Presentation

Optional root keys:

- `title`, `subtitle`, `caption` (e.g. the data source), `height` (default 300), `ariaLabel`.
- `legend: false | top | bottom`. A legend appears automatically when there are two or
  more series.
- `tooltip: false` turns off the hover tooltip.
- `colors`: a list (`[blue, orange]`) or a mapping per series (`{Actual: blue, Forecast: gray}`).

### Axes

`x` and `y` can be a mapping. In presets, put the field under `field`, or `fields` for a
list of series:

```yaml
y:
  field: revenue
  label: Revenue
  format: currency      # tick, tooltip, and label format
  min: 0                # also: max, zero: true
  ticks: 5
x:
  field: month
  rotate: -30           # tilt long tick labels
  hidden: true          # hide the axis but keep the scale
```

Formats: `auto` (default; compacts 12,000 to 12K), `number`, `integer`, `compact`,
`percent` (0.12 → 12%), `currency`, `date`, `month`, `year`, `plain`. For details, use a
mapping such as `{style: currency, currency: EUR, decimals: 0}` or
`{style: number, suffix: " kg"}`.

### Colors

Prefer named colors. They follow the user's theme in light and dark mode: `blue`,
`orange`, `green`, `purple`, `pink`, `cyan`, `yellow`, `red`, `gray`, `accent`, `muted`,
`text`, and the palette slots `color-1` … `color-8`. Quoted hex (`"#2563eb"`, quoted because
`#` starts a YAML comment) and CSS color names also work but do not adapt to the theme.
Never emit `var(...)`.

### Annotations

Use `annotations` to call out what matters. It works with every type except pie and donut,
and with custom marks:

```yaml
annotations:
  - {y: 75, label: Goal}                    # dashed horizontal line
  - {x: Week 3, label: Launch}              # dashed vertical line
  - {x: Week 4, y: 82, label: Record high}  # circled point
  - {y: 50, label: Floor, color: red, style: solid}   # style: dashed | solid | dotted
```

## Full control: marks

To compose a chart directly, skip `type` and list marks. Marks draw in order, so later
marks paint on top. Each `marks` item has exactly one mark name, with its options
directly inside it (no `options` wrapper). `marks` can also be added after a `type` to
layer extra geometry onto a preset.

```goodcharts
title: Revenue vs target
data: |
  month,revenue,target
  2024-01,42000,40000
  2024-02,48000,45000
  2024-03,51000,50000
marks:
  - areaY: {x: month, y: revenue, fill: blue}
  - lineY: {x: month, y: revenue, stroke: blue, points: true}
  - lineY: {x: month, y: target, stroke: gray, strokeDasharray: "4 4"}
  - text: {x: month, y: revenue, text: revenue, format: compact, dy: -10}
y: {format: currency, zero: true}
```

Marks: `lineY`, `lineX`, `areaY`, `areaX`, `barY`, `barX`, `dot`, `text`, `ruleX`, `ruleY`,
`cell`, `rect`, `boxY`, `boxX`, `tickX`, `tickY`, `bandX`, `bandY`, `link`, `arrow`,
`differenceY`, `linearRegressionY`, `linearRegressionX`, `frame`, `crosshair`.

- Channels such as `x`, `y`, `y1`, `y2`, `z`, `color`, and `text` name data fields. Use
  `z` or `color` to split series.
- Paint options are `stroke`, `fill`, `fillOpacity`, `strokeWidth`, `strokeDasharray`, `r`,
  and `radius`. A `text` mark accepts `format`, `dx`, `dy`, `anchor`, `fontSize`, and
  `fontWeight`.
- `curve`: `smooth` (the default for lines and areas), `linear`, `step`, `stepAfter`,
  `stepBefore`, `natural`, `basis`, `cardinal`, `catmullRom`, `monotoneX`, `monotoneY`.
- Repeated x positions in `barY` and `areaY` stack automatically.
- Scales are inferred: `band` for bars, `point` for text categories, `time` for dates,
  and `linear` for numbers. Override one with `x: {scale: point}` (`linear`, `band`,
  `point`, `time`).
- `data` can be a mapping of named data sets. A mark then picks one with `data: name`, or
  uses an inline array such as `ruleY: {data: [70]}`.
- Other root options (`margin`, `clip`, `focus`, `theme`) are passed to TanStack Charts.

GoodCharts never evaluates JavaScript. Do not emit functions, accessors, transforms,
responsive builders, or scale instances.

## Choosing well

- Use one message per chart, and say it in the `title`. Put units or context in the `subtitle`.
- Over time, use `line`, or `area` for one volume. Across categories, use `bar`, with
  `horizontal: true` for long labels or more than 8 categories, and `sort: desc` for rankings.
- Show part-to-whole with `donut` or `pie` for 6 or fewer slices. With more, or when
  comparing groups, use `bar` with `stacked: percent`.
- Use `annotations` to mark goals and turning points instead of explaining them in prose.
- Keep at most about 6 series, and use `colors` to stress one series against `gray`.

## Markdown tables

In reading view, a table with a label column and at least one numeric column gets a
chart toggle. Ordered labels (years, dates, or numbers) become a line chart, and short
category lists become a bar chart. `$`, `,`, and `%` in cells are understood. Prefer a
table when the reader should also see the exact numbers.

## Verification

When Obsidian is running:

1. Reload `goodcharts`.
2. Check the developer console for errors. A chart that fails to compile shows its
   error message in place of the chart.
3. Look at the note in reading view, in both light and dark themes if you can.

Do not create or change unrelated vault notes only to verify a chart.
