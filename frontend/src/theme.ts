import { Badge, createTheme, Tooltip, type CSSVariablesResolver } from '@mantine/core';
import { toneLight } from './lib/tone';

export const theme = createTheme({
  // Darker primary and dimmed text: the stock shades fail WCAG AA on this background.
  primaryShade: { light: 8, dark: 8 },
  primaryColor: 'indigo',
  fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  fontFamilyMonospace: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
  defaultRadius: 'md',
  respectReducedMotion: true,
  components: {
    Badge: Badge.extend({ styles: { root: { textTransform: 'none' } } }),
    // A tooltip often carries the only explanation of a figure, so it opens on keyboard focus and on touch as well
    // as on hover. Its target must be focusable for that: see `TipTarget`.
    Tooltip: Tooltip.extend({ defaultProps: { events: { hover: true, focus: true, touch: true } } }),
  },
});

/**
 * Contrast adjustments on top of Mantine's defaults. `dimmed` moves from gray-6/dark-2
 * (3.3:1 and 4.7:1) to values that clear WCAG AA for small text, on a hovered or selected table row as well as at
 * rest, and anchors follow the primary colour at a readable shade in both schemes. Placeholders take the dimmed
 * colour, since a placeholder such as "All" can be the only sign of a field's state. The text of `light` badges,
 * alerts and buttons is shade 9 on shade 1 by default, which is 2.7 to 4.3:1 for yellow, lime, orange, green and teal,
 * so every palette colour gets the same darkened text as `tone()`. `--vibonomics-focus` is the focus ring: shade 8
 * is 2.4:1 on the dark surfaces, so dark mode uses shade 4 (see `GLOBAL_CSS`).
 */
export const cssVariablesResolver: CSSVariablesResolver = (mantineTheme) => ({
  variables: {},
  light: {
    '--mantine-color-dimmed': '#5c6370',
    '--mantine-color-placeholder': '#5c6370',
    '--mantine-color-anchor': 'var(--mantine-color-indigo-8)',
    '--vibonomics-focus': 'var(--mantine-color-indigo-8)',
    ...Object.fromEntries(
      Object.keys(mantineTheme.colors)
        .filter((color) => color !== 'dark')
        .map((color) => [`--mantine-color-${color}-light-color`, toneLight(color)]),
    ),
  },
  dark: {
    '--mantine-color-dimmed': '#a6a6a6',
    '--mantine-color-placeholder': '#a6a6a6',
    '--mantine-color-anchor': 'var(--mantine-color-indigo-4)',
    '--vibonomics-focus': 'var(--mantine-color-indigo-4)',
  },
});

/**
 * The few rules Mantine's props cannot express, rendered once by `App`. Mantine draws its focus ring and the focused
 * input border in the filled primary colour, which in dark mode is too dark to see on the page (WCAG 1.4.11), so both
 * take `--vibonomics-focus`. A table row that takes focus gets the same ring inside its edges: browsers do not paint
 * `outline: auto` on a `<tr>`.
 */
export const GLOBAL_CSS = `
.mantine-focus-auto:focus-visible, .mantine-focus-always:focus { outline-color: var(--vibonomics-focus); }
.mantine-Input-input[data-variant] { --input-bd-focus: var(--vibonomics-focus); }
tr[data-focus-row]:focus-visible { outline: 2px solid var(--vibonomics-focus); outline-offset: -2px; }
`;
