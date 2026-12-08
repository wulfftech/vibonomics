/** Column sizing for the models table: content-sized columns that share leftover width. */

export interface ColumnSpec {
  id: string;
  min: number;
  max: number;
  /** Share of leftover width this column should take; 0 or absent means fixed. */
  grow?: number;
}

/** The font stacks text is measured in: pass the theme's (`theme.fontFamily`, `theme.fontFamilyMonospace`). */
export interface FontStacks {
  sans: string;
  mono: string;
}

/** A rough width per character for when there is no canvas (tests, or a browser that refuses one). */
const CANVAS_FALLBACK = 7;
let textContext: CanvasRenderingContext2D | null | undefined;

/** The rendered width of `text` in px, measured on a canvas in the given font. */
export function textWidth(text: string, fonts: FontStacks, mono = false, weight = 400, size = 12): number {
  if (text === '' || typeof document === 'undefined') {
    return text.length * CANVAS_FALLBACK;
  }
  if (textContext === undefined) {
    textContext = document.createElement('canvas').getContext('2d');
  }
  if (textContext === null) {
    return text.length * CANVAS_FALLBACK * (size / 12);
  }
  textContext.font = `${weight} ${size}px ${mono ? fonts.mono : fonts.sans}`;
  return textContext.measureText(text).width;
}

/** The widest of `values` as `textWidth` measures them. */
export function widest(values: Iterable<string>, fonts: FontStacks, mono = false, weight = 400, size = 12): number {
  let width = 0;
  for (const value of values) {
    width = Math.max(width, textWidth(value, fonts, mono, weight, size));
  }
  return width;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Start from the measured content width (clamped), then hand out spare space to growing columns
 * in proportion to their weight, never past their maximum.
 */
export function layoutColumns(
  measured: Record<string, number>,
  columns: ColumnSpec[],
  available: number,
): Record<string, number> {
  const state = columns.map((column) => ({
    ...column,
    width: clamp(measured[column.id] ?? column.min, column.min, column.max),
  }));
  let extra = available - state.reduce((sum, column) => sum + column.width, 0);
  while (extra > 1) {
    const growing = state.filter((column) => (column.grow ?? 0) > 0 && column.width < column.max);
    if (growing.length === 0) {
      break;
    }
    const weight = growing.reduce((sum, column) => sum + (column.grow ?? 0), 0);
    let used = 0;
    for (const column of growing) {
      const room = column.max - column.width;
      const share = Math.min(room, (extra * (column.grow ?? 0)) / weight);
      column.width += share;
      used += share;
    }
    if (used < 1) {
      break;
    }
    extra -= used;
  }
  return Object.fromEntries(state.map((column) => [column.id, Math.round(column.width)]));
}
