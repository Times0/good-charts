import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createChartScene } from "@tanstack/charts";
import { compileChartSource } from "../src/chart";

const documents = ["README.md", "skills/goodcharts/SKILL.md"];

describe("documented examples", () => {
  for (const document of documents) {
    const blocks = [...readFileSync(document, "utf8").matchAll(/```goodcharts\n([\s\S]*?)```/g)]
      .map((match) => match[1]);

    test.each(blocks.map((block, index) => [`${document} #${index + 1}`, block]))("%s compiles and renders", (_name, block) => {
      const chart = compileChartSource(block);
      const scene = createChartScene(chart.definition, { width: 640, height: chart.height });
      expect(scene.nodes.length).toBeGreaterThan(0);
    });
  }
});
