import { createContext } from 'react';

/**
 * True inside a Models table row. The table is one tab stop that moves between rows with the arrow keys, so the
 * tooltip targets in a row are not tab stops of their own: ArrowRight and ArrowLeft move between them instead
 * (`data-row-item`). Everywhere else a tooltip target is an ordinary tab stop (`TipTarget`).
 */
export const RowTipsContext = createContext(false);

/** Marks an element that ArrowRight and ArrowLeft reach inside a focused table row. */
export const ROW_ITEM = 'data-row-item';
