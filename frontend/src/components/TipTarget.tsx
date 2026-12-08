import { forwardRef, type CSSProperties, type ReactNode } from 'react';

/**
 * A focusable wrapper for the target of a `Tooltip` that carries information (a reason, a formula, a source). The
 * theme opens tooltips on focus and touch, but only a focusable target can take focus, and a Badge, Text or icon
 * cannot. Use it for any tooltip whose text a keyboard or touch user needs; a tooltip on a button already works.
 */
export const TipTarget = forwardRef<
  HTMLSpanElement,
  {
    children: ReactNode;
    style?: CSSProperties;
    label?: string;
    /** -1 inside a roving-tabindex row, which reaches its controls with the arrow keys. */
    tabIndex?: number;
  }
>(function TipTarget({ children, style, label, tabIndex = 0, ...others }, ref) {
  return (
    <span
      ref={ref}
      tabIndex={tabIndex}
      aria-label={label}
      className="mantine-focus-auto"
      style={{ display: 'inline-flex', alignItems: 'center', borderRadius: 4, cursor: 'help', ...style }}
      {...others}
    >
      {children}
    </span>
  );
});
