import { Tooltip } from '@mantine/core';
import type { SVGProps } from 'react';

const LABEL = 'Managed by Vibonomics';

/** The logo's two strokes, from public/favicon.svg. A plain element rather than a component, so Tooltip can ref it. */
function markSvg(size: number, a11y: SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...a11y}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0, color: 'var(--mantine-color-anchor)' }}
    >
      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
      <path d="m19 9-5 5-4-4-3 3" />
    </svg>
  );
}

/**
 * The Vibonomics logo (the paths of public/favicon.svg), to flag what Vibonomics keeps up to date. It is an image with
 * a name, so a row that holds it reads "Managed by Vibonomics" to a screen reader. `decorative` drops the name and the
 * tooltip, for the logo beside the product's own name (the header, the login card), where it says nothing new.
 */
export function VibonomicsMark({ size = 16, decorative = false }: { size?: number; decorative?: boolean }) {
  if (decorative) {
    return markSvg(size, { 'aria-hidden': true, focusable: false });
  }
  return (
    <Tooltip label={LABEL} withArrow>
      {markSvg(size, { role: 'img', 'aria-label': LABEL })}
    </Tooltip>
  );
}
