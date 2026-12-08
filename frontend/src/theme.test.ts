import { DEFAULT_THEME, darken, mergeMantineTheme } from '@mantine/core';
import { describe, expect, it } from 'vitest';
import { cssVariablesResolver, theme } from './theme';

type Rgb = [number, number, number];

const PALETTE = DEFAULT_THEME.colors;
const resolved = cssVariablesResolver(mergeMantineTheme(DEFAULT_THEME, theme));

function fromHex(hex: string): Rgb {
  const digits = hex.replace('#', '');
  return [0, 2, 4].map((offset) => parseInt(digits.slice(offset, offset + 2), 16) / 255) as Rgb;
}

function fromRgba(css: string): Rgb {
  const channels = /rgba?\(([^)]+)\)/.exec(css)?.[1].split(',') ?? [];
  return channels.slice(0, 3).map((channel) => Number(channel) / 255) as Rgb;
}

/** A hex value, or a `var(--mantine-color-<name>-<shade>)` reference to the palette. */
function colour(css: string): Rgb {
  const palette = /^var\(--mantine-color-([a-z]+)-(\d)\)$/.exec(css);
  return palette === null ? fromHex(css) : fromHex(PALETTE[palette[1]][Number(palette[2])]);
}

function luminance(color: Rgb): number {
  const [red, green, blue] = color.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Where dimmed text, placeholders and the focus ring sit: page, card, a hovered table row, a selected row. */
const SURFACES: Record<'light' | 'dark', Record<string, Rgb>> = {
  light: {
    page: fromHex('#ffffff'),
    'hovered row': fromHex(PALETTE.gray[1]),
    'selected row': fromHex(PALETTE.indigo[1]),
  },
  dark: {
    page: fromHex(PALETTE.dark[7]),
    card: fromHex(PALETTE.dark[6]),
    'hovered row': fromHex(PALETTE.dark[5]),
    'selected row': fromRgba(darken(PALETTE.indigo[9], 0.5)),
  },
};

function below(variable: string, minimum: number): string[] {
  const found: string[] = [];
  for (const scheme of ['light', 'dark'] as const) {
    const value = (resolved[scheme] as Record<string, string>)[variable];
    for (const [where, surface] of Object.entries(SURFACES[scheme])) {
      const ratio = contrast(colour(value), surface);
      if (ratio < minimum) {
        found.push(`${variable} in ${scheme} mode on the ${where}: ${ratio.toFixed(2)}`);
      }
    }
  }
  return found;
}

describe('theme contrast', () => {
  it('keeps dimmed text and placeholders at WCAG AA on every surface, hovered and selected rows included', () => {
    expect([...below('--mantine-color-dimmed', 4.5), ...below('--mantine-color-placeholder', 4.5)]).toEqual([]);
  });

  it('keeps the focus ring at 3:1 against every surface (WCAG 1.4.11)', () => {
    expect(below('--vibonomics-focus', 3)).toEqual([]);
  });
});
