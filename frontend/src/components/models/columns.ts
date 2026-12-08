import type { ColumnSpec, FontStacks } from '../../lib/autoWidths';
import { textWidth, widest } from '../../lib/autoWidths';
import { compactTokens, DASH, money } from '../../lib/format';
import type { EnrichedModel, SortKey } from '../../lib/modelTable';
import { modelBadgeLabels } from '../../lib/modelText';

/** The Models table's columns, value first. The select and Model columns are pinned on horizontal scroll. */
export type ColumnId =
  | 'select'
  | 'model'
  | 'provider'
  | 'value'
  | 'score'
  | 'task'
  | 'blended'
  | 'intel'
  | 'coding'
  | 'agentic'
  | 'discount'
  | 'inout'
  | 'context'
  | 'released';

export interface Column extends ColumnSpec {
  id: ColumnId;
  /** The header text, also the name in the column menu. */
  label: string;
  sort?: SortKey;
  /** What the column holds, shown on the header and in the column menu. */
  help?: string;
}

export const COLUMNS: Column[] = [
  { id: 'select', label: 'Select', min: 40, max: 40 },
  { id: 'model', label: 'Model', sort: 'name', min: 260, max: 560, grow: 0.55 },
  { id: 'provider', label: 'Provider', sort: 'provider', min: 110, max: 210, grow: 0.1 },
  {
    id: 'value',
    label: 'Value index',
    sort: 'value',
    min: 116,
    max: 136,
    help: 'Score points per dollar per task, as an index from 0 to 100 on a log scale. 100 is the best value among the rows shown.',
  },
  {
    id: 'score',
    label: 'Score',
    sort: 'score',
    min: 120,
    max: 180,
    grow: 0.05,
    help: 'The composite of the benchmark scores, 0 to 100, with the number of sources it rests on.',
  },
  {
    id: 'task',
    label: '$/task',
    sort: 'taskCost',
    min: 96,
    max: 124,
    help: 'Cost of one task: measured by your tests, else reported by benchmarks, else estimated from the usage profile.',
  },
  {
    id: 'blended',
    label: 'Blended $/1M',
    sort: 'blended',
    min: 130,
    max: 180,
    grow: 0.05,
    help: 'Input, output and cached-input prices folded into one price per 1M tokens with the usage profile weights.',
  },
  { id: 'intel', label: 'Intelligence', sort: 'intelligence', min: 116, max: 132 },
  { id: 'coding', label: 'Coding', sort: 'coding', min: 88, max: 104 },
  { id: 'agentic', label: 'Agentic', sort: 'agentic', min: 92, max: 110 },
  { id: 'discount', label: 'Discount', min: 86, max: 112 },
  { id: 'inout', label: 'In / Out $/1M', min: 116, max: 170 },
  { id: 'context', label: 'Context', sort: 'context', min: 84, max: 104 },
  { id: 'released', label: 'Released / Seen', min: 140, max: 160 },
];

/** The columns a first visit shows: the value-first subset. The rest are one click away in the column menu. */
export const DEFAULT_VISIBLE: ColumnId[] = ['model', 'provider', 'value', 'score', 'task', 'blended', 'context'];

/** Always shown: the row's checkbox and its identity. */
export const FIXED_COLUMNS: ReadonlySet<ColumnId> = new Set(['select', 'model']);

/** localStorage key the column choice is kept under. */
export const COLUMNS_KEY = 'vibonomics.models.columns';

const KNOWN = new Set<string>(COLUMNS.map((column) => column.id));

/** Repairs a stored column list: unknown ids dropped, the fixed columns put back. */
export function sanitizeColumns(stored: ColumnId[]): ColumnId[] {
  if (!Array.isArray(stored)) {
    return DEFAULT_VISIBLE;
  }
  const kept = stored.filter((id): id is ColumnId => typeof id === 'string' && KNOWN.has(id));
  return kept.includes('model') ? kept : ['model', ...kept];
}

/** A phone puts the answer next to the pinned Model column: value and $/task, then the rest in the usual order. */
const PHONE_FIRST: ColumnId[] = ['select', 'model', 'value', 'task'];
const PHONE_SIZES: Partial<Record<ColumnId, Partial<Column>>> = {
  model: { min: 160, max: 160, grow: 0 },
  // The header's help text still says it is the value index.
  value: { label: 'Value', min: 84, max: 84 },
  task: { min: 88, max: 88 },
};

/** The columns to draw, in order. */
export function visibleColumns(visible: readonly ColumnId[], phone: boolean): Column[] {
  const shown = COLUMNS.filter((column) => FIXED_COLUMNS.has(column.id) || visible.includes(column.id));
  if (!phone) {
    return shown;
  }
  const rank = (column: Column) => {
    const index = PHONE_FIRST.indexOf(column.id);
    return index === -1 ? PHONE_FIRST.length + COLUMNS.indexOf(column) : index;
  };
  // The pinned Model column gives up width on a phone (its name and id truncate), so value and $/task fit beside it.
  return [...shown]
    .sort((a, b) => rank(a) - rank(b))
    .map((column) => (column.id in PHONE_SIZES ? { ...column, ...PHONE_SIZES[column.id] } : column));
}

const BADGE_GAP = 6;
/** Mantine's xs badge: 6px of padding either side and a 1px border. */
const BADGE_CHROME = 14;
/** `horizontalSpacing="xs"` on both sides. */
const CELL_PADDING = 20;
/** The own-test mark (a 12 px icon) and the gap before it, in the score cells. */
const MARK_WIDTH = 16;
/** A row action (copy, config) and the gap before it. */
const ACTION_WIDTH = 26;
/** The provider dot and its gap, before the name. */
const DOT_WIDTH = 14;
/** A sort arrow and its gap, after a header label. */
const SORT_ICON = 18;

/** The widest of a model's name line (dot, name, badges) and its id line (id, copy, config, meta). */
function modelCellWidth(model: EnrichedModel, fonts: FontStacks): number {
  const { row } = model;
  const badges = modelBadgeLabels(row, model.alsoOnGo).reduce(
    (sum, label) => sum + BADGE_GAP + textWidth(label, fonts, false, 700, 9) + BADGE_CHROME,
    0,
  );
  const nameLine = DOT_WIDTH + textWidth(row.name, fonts, false, 500, 14) + badges;
  // The meta text after the id gives way first, so only the id and the two actions must fit.
  const idLine = textWidth(row.model_id, fonts, true, 400, 12) + 2 * ACTION_WIDTH;
  return Math.max(nameLine, idLine) + CELL_PADDING;
}

function headerWidth(column: Column, fonts: FontStacks): number {
  return textWidth(column.label, fonts, false, 600, 14) + (column.sort ? SORT_ICON : 0) + CELL_PADDING;
}

/**
 * Content-sized widths. The page measures the whole list once, not the filtered rows, so the columns keep their
 * widths while the filters change.
 */
export function measureColumns(models: EnrichedModel[], fonts: FontStacks): Record<ColumnId, number> {
  const rows = models.map((model) => model.row);
  const head = Object.fromEntries(COLUMNS.map((column) => [column.id, headerWidth(column, fonts)])) as Record<
    ColumnId,
    number
  >;
  const content: Record<ColumnId, number> = {
    select: 40,
    model: models.reduce((width, model) => Math.max(width, modelCellWidth(model, fonts)), 0),
    provider: widest(
      rows.map((row) => row.provider_name),
      fonts,
      false,
      400,
      14,
    ),
    value: textWidth('100', fonts, false, 500, 14) + 64 + CELL_PADDING,
    score: textWidth('100 3 src tested 100', fonts, false, 600) + CELL_PADDING + MARK_WIDTH,
    task: textWidth('$123.45', fonts, false, 500, 14) + 16 + CELL_PADDING,
    blended:
      widest(
        models.map((model) =>
          model.blended === null
            ? DASH
            : model.listBlended !== null && model.listBlended > model.blended
              ? `${money(model.blended)} (${money(model.listBlended)})`
              : money(model.blended),
        ),
        fonts,
        false,
        600,
        14,
      ) + CELL_PADDING,
    intel: 0,
    coding: 0,
    agentic: 0,
    discount: 0,
    inout: widest(
      rows.map((row) => `${money(row.price.input)} / ${money(row.price.output)}`),
      fonts,
    ),
    context: widest(
      rows.map((row) => compactTokens(row.context_length)),
      fonts,
      false,
      400,
      14,
    ),
    released: Math.max(textWidth('2026-10-24', fonts), textWidth('seen 12mo ago', fonts)),
  };
  // The provider column holds a dot before the name; every column must also fit its header.
  content.provider += DOT_WIDTH + CELL_PADDING;
  content.inout += CELL_PADDING;
  content.context += CELL_PADDING;
  content.released += CELL_PADDING;
  return Object.fromEntries(
    COLUMNS.map((column) => [column.id, Math.max(content[column.id], column.id === 'select' ? 0 : head[column.id])]),
  ) as Record<ColumnId, number>;
}
