import { Chart } from "@tanstack/charts/preact";
import type { CompiledChart } from "./engine";

export { compileChartInput, compileChartSource, type CompiledChart } from "./engine";

export function ChartView({ chart }: { chart: CompiledChart }) {
  return (
    <figure class="goodcharts-chart">
      {chart.title || chart.subtitle ? (
        <figcaption class="goodcharts-chart__header">
          {chart.title ? <div class="goodcharts-chart__title">{chart.title}</div> : null}
          {chart.subtitle ? <div class="goodcharts-chart__subtitle">{chart.subtitle}</div> : null}
        </figcaption>
      ) : null}
      <div class="goodcharts-chart__plot" style={{ height: `${chart.height}px` }}>
        <Chart
          definition={chart.definition}
          height={chart.height}
          ariaLabel={chart.ariaLabel}
        />
      </div>
      {chart.caption ? <div class="goodcharts-chart__caption">{chart.caption}</div> : null}
    </figure>
  );
}
