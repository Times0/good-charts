import type { ChartTheme } from "@tanstack/charts";

export const PALETTE_SIZE = 8;

/**
 * Palette slots are CSS variables defined in styles.css. They default to Obsidian's
 * theme-aware named colors, so charts follow light, dark, and community themes.
 */
export const palette = Array.from(
  { length: PALETTE_SIZE },
  (_, index) => `var(--goodcharts-color-${index + 1})`,
);

/** Named colors that resolve to theme-aware Obsidian variables. */
const namedColors: Record<string, string> = {
  accent: "var(--goodcharts-accent)",
  blue: "var(--goodcharts-blue)",
  orange: "var(--goodcharts-orange)",
  green: "var(--goodcharts-green)",
  purple: "var(--goodcharts-purple)",
  pink: "var(--goodcharts-pink)",
  cyan: "var(--goodcharts-cyan)",
  yellow: "var(--goodcharts-yellow)",
  red: "var(--goodcharts-red)",
  gray: "var(--goodcharts-gray)",
  grey: "var(--goodcharts-gray)",
  muted: "var(--goodcharts-muted)",
  text: "currentColor",
};

export const themeColorNames = Object.keys(namedColors);

export function resolvePaint(value: string): string {
  const trimmed = value.trim();
  const named = namedColors[trimmed.toLowerCase()];
  if (named) {
    return named;
  }
  const slot = /^(?:color|series)-?([1-8])$/i.exec(trimmed);
  if (slot) {
    return palette[Number(slot[1]) - 1];
  }
  return trimmed;
}

export const chartTheme: Partial<ChartTheme> = {
  foreground: "currentColor",
  muted: "var(--goodcharts-muted)",
  grid: "currentColor",
  background: "transparent",
  palette,
};

/** A theme-aware tint of a palette color, used for sequential color ramps. */
export function tint(color: string, amount: number): string {
  const percent = Math.round(Math.max(0, Math.min(1, amount)) * 100);
  return `color-mix(in srgb, ${color} ${percent}%, var(--goodcharts-surface))`;
}
