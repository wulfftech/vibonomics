import {
  ActionIcon,
  Badge,
  Card,
  Checkbox,
  Group,
  Table,
  Text,
  Tooltip,
  UnstyledButton,
  useMantineTheme,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, Code } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { UsageProfile } from '../../api/types';
import { layoutColumns, type FontStacks } from '../../lib/autoWidths';
import { copyText } from '../../lib/clipboard';
import { compactTokens, DASH, money, relativeTime } from '../../lib/format';
import type { DisplayRow, EnrichedModel, GroupSummary, SortKey, SortState } from '../../lib/modelTable';
import { providerTextColor } from '../../lib/providerColors';
import { CopyIconButton } from '../CopyIconButton';
import { EmptyState } from '../DataState';
import { ProviderDot } from '../ProviderDot';
import { BlendedCell, CompositeCell, DiscountCell, ModelNameCell, ScoreNumber, TaskCostCell, ValueCell } from './cells';
import { COLUMNS, measureColumns, visibleColumns, type Column, type ColumnId } from './columns';
import { ROW_ITEM, RowTipsContext } from './rowTips';
import { Tip } from './Tip';

const HEADER_HEIGHT = 37;
const ROW_HEIGHT = 53;
const GROUP_ROW_HEIGHT = 41;
/** How far PageUp and PageDown move the focused row. */
const PAGE_STEP = 10;
const NOT_TESTABLE = 'Add an API key for this provider to test it';
const NOT_TESTABLE_OPENCODE_FREE = 'Free OpenCode models run only in the OpenCode client. Pick a paid model or Go.';
const ROW_ITEM_PROPS = { [ROW_ITEM]: '' };
const BORDER = 'var(--table-border-color)';
const FOCUS = 'var(--vibonomics-focus)';

function SortButton({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: SortKey;
  sort: SortState;
  onSort: (key: SortKey) => void;
}) {
  const active = sort.key === sortKey;
  return (
    <UnstyledButton onClick={() => onSort(sortKey)} fz="sm" fw={600} className="mantine-focus-auto">
      <Group gap={4} wrap="nowrap">
        {label}
        {active ? (
          sort.dir === 'asc' ? (
            <ArrowUp size={14} aria-hidden />
          ) : (
            <ArrowDown size={14} aria-hidden />
          )
        ) : (
          <ArrowUpDown size={14} opacity={0.4} aria-hidden />
        )}
      </Group>
    </UnstyledButton>
  );
}

function ariaSort(sort: SortState, keys: SortKey[]): 'ascending' | 'descending' | 'none' {
  return keys.includes(sort.key) ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
}

export interface RowHandlers {
  onToggle: (id: number) => void;
  onOpen: (id: number) => void;
  onConfig: (id: number) => void;
}

/** Where the pinned columns sit: the select column at the edge, the Model column after it. */
interface Pins {
  select: number;
  model: number;
}

/**
 * The background of a pinned cell. Other cells let the row's colour show through, but a pinned cell must be opaque
 * or the columns scrolling under it would show, so it paints the row's state itself: hovered, selected or plain.
 */
function pinnedBackground(selected: boolean, hovered: boolean): string {
  if (selected) {
    return 'linear-gradient(var(--mantine-primary-color-light), var(--mantine-primary-color-light)), var(--mantine-color-body)';
  }
  return hovered ? 'var(--table-hover-color)' : 'var(--mantine-color-body)';
}

/**
 * Pinned cells paint over the row's focus ring (an outline on the `<tr>`), so they draw their part of it, and the
 * Model cell draws the rule that separates the pinned columns from the rest.
 */
function pinnedStyle(column: 'select' | 'model', pins: Pins, selected: boolean, hovered: boolean, ring: boolean) {
  const shadows: string[] = [];
  if (ring) {
    shadows.push(`inset 0 2px 0 ${FOCUS}`, `inset 0 -2px 0 ${FOCUS}`);
    if (column === 'select') {
      shadows.push(`inset 2px 0 0 ${FOCUS}`);
    }
  }
  if (column === 'model') {
    shadows.push(`inset -1px 0 0 ${BORDER}`);
  }
  return {
    position: 'sticky',
    left: pins[column],
    zIndex: 1,
    background: pinnedBackground(selected, hovered),
    boxShadow: shadows.join(', ') || undefined,
  } satisfies CSSProperties;
}

const ModelTr = memo(function ModelTr({
  model,
  profile,
  columns,
  pins,
  selected,
  index,
  tabStop,
  actionSize,
  measure,
  handlers,
}: {
  model: EnrichedModel;
  profile: UsageProfile;
  columns: Column[];
  pins: Pins;
  selected: boolean;
  index: number;
  tabStop: boolean;
  actionSize: number;
  measure: (node: Element | null) => void;
  handlers: RowHandlers;
}) {
  const { row } = model;
  const [hovered, setHovered] = useState(false);
  const [ring, setRing] = useState(false);
  const checkbox = (
    <Checkbox
      size="xs"
      aria-label={`Select ${row.name} (${row.provider_name})`}
      checked={selected}
      disabled={!row.testable}
      tabIndex={-1}
      {...ROW_ITEM_PROPS}
      onChange={() => handlers.onToggle(row.id)}
    />
  );
  // The actions sit on the id line; a negative margin keeps a 24 px target from making the row taller.
  const actionStyle: CSSProperties = actionSize <= 24 ? { margin: '-3px 0' } : {};
  const actions = (
    <>
      <CopyIconButton
        value={row.model_id}
        label={`Copy model ID ${row.model_id}`}
        size={actionSize}
        tabIndex={-1}
        style={actionStyle}
        {...ROW_ITEM_PROPS}
      />
      <Tooltip label="Config snippets" withArrow>
        <ActionIcon
          variant="subtle"
          color="gray"
          size={actionSize}
          aria-label={`Config snippets for ${row.name}`}
          tabIndex={-1}
          style={actionStyle}
          {...ROW_ITEM_PROPS}
          onClick={(event) => {
            event.stopPropagation();
            handlers.onConfig(row.id);
          }}
        >
          <Code size={14} />
        </ActionIcon>
      </Tooltip>
    </>
  );

  const cells: Record<ColumnId, ReactNode> = {
    select: row.testable ? (
      checkbox
    ) : (
      <Tip
        maw={280}
        label={row.provider_type === 'opencode' && row.is_free ? NOT_TESTABLE_OPENCODE_FREE : NOT_TESTABLE}
      >
        {checkbox}
      </Tip>
    ),
    model: <ModelNameCell row={row} alsoOnGo={model.alsoOnGo} actions={actions} />,
    provider: (
      <Group gap={6} wrap="nowrap" miw={0}>
        <ProviderDot type={row.provider_type} />
        <Text size="sm" truncate="end" style={{ color: providerTextColor(row.provider_type) }}>
          {row.provider_name}
        </Text>
      </Group>
    ),
    value: <ValueCell model={model} />,
    score: <CompositeCell row={row} />,
    task: <TaskCostCell model={model} profile={profile} />,
    blended: <BlendedCell model={model} profile={profile} />,
    intel: <ScoreNumber value={row.scores.intelligence} />,
    coding: <ScoreNumber value={row.scores.coding} ownTest={row.scores.own_test_preferred} />,
    agentic: <ScoreNumber value={row.scores.agentic} ownTest={row.scores.own_test_preferred} />,
    discount: <DiscountCell row={row} />,
    inout: (
      <Text size="xs">
        {row.price.input === null && row.price.output === null
          ? DASH
          : `${money(row.price.input)} / ${money(row.price.output)}`}
      </Text>
    ),
    context: <Text size="sm">{compactTokens(row.context_length)}</Text>,
    released: (
      <>
        <Text size="xs" style={{ whiteSpace: 'nowrap' }}>
          {row.release_date ?? DASH}
        </Text>
        <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
          seen {relativeTime(row.first_seen)}
        </Text>
      </>
    ),
  };

  return (
    <Table.Tr
      ref={measure}
      data-index={index}
      data-row-index={index}
      data-focus-row=""
      aria-rowindex={index + 2}
      tabIndex={tabStop ? 0 : -1}
      style={{ cursor: 'pointer' }}
      bg={selected ? 'var(--mantine-primary-color-light)' : undefined}
      onClick={() => handlers.onOpen(row.id)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={(event) =>
        setRing(event.target === event.currentTarget && event.currentTarget.matches(':focus-visible'))
      }
      onBlur={() => setRing(false)}
    >
      {columns.map((column) => {
        if (column.id === 'select') {
          return (
            <Table.Td
              key={column.id}
              style={pinnedStyle('select', pins, selected, hovered, ring)}
              onClick={(event) => {
                // The whole cell is the checkbox's target, not just the 16 px box.
                event.stopPropagation();
                if (row.testable && (event.target as HTMLElement).tagName !== 'INPUT') {
                  handlers.onToggle(row.id);
                }
              }}
            >
              {cells.select}
            </Table.Td>
          );
        }
        return (
          <Table.Td
            key={column.id}
            style={column.id === 'model' ? pinnedStyle('model', pins, selected, hovered, ring) : undefined}
          >
            {cells[column.id]}
          </Table.Td>
        );
      })}
    </Table.Tr>
  );
});

const GroupTr = memo(function GroupTr({
  group,
  index,
  span,
  tabStop,
  measure,
  onToggle,
}: {
  group: GroupSummary;
  index: number;
  span: number;
  tabStop: boolean;
  measure: (node: Element | null) => void;
  onToggle: (key: string) => void;
}) {
  const stats = [
    group.cheapestBlended !== null ? `from ${money(group.cheapestBlended)}/1M` : null,
    group.bestScore !== null ? `best score ${Math.round(group.bestScore)}` : null,
    group.bestValueIndex !== null ? `best value ${Math.round(group.bestValueIndex)}` : null,
  ].filter(Boolean);
  return (
    <Table.Tr
      ref={measure}
      data-index={index}
      data-row-index={index}
      data-focus-row=""
      aria-rowindex={index + 2}
      aria-expanded={!group.collapsed}
      tabIndex={tabStop ? 0 : -1}
      bg="var(--mantine-color-default-hover)"
    >
      <Table.Td colSpan={span} py={6}>
        {/* Pinned like the Model column, so the group's name stays in view while the columns scroll sideways. The cell
            spans the whole scrolling table, so the cap on the width is what lets the stats wrap on a phone. */}
        <div style={{ position: 'sticky', left: 10, display: 'inline-block', maxWidth: 'calc(100vw - 48px)' }}>
          <UnstyledButton
            tabIndex={-1}
            onClick={() => onToggle(group.key)}
            aria-expanded={!group.collapsed}
            aria-label={`${group.collapsed ? 'Expand' : 'Collapse'} ${group.label}`}
          >
            <Group gap="xs" wrap="wrap" style={{ rowGap: 0 }}>
              {group.collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
              {group.colorType && <ProviderDot type={group.colorType} size={10} />}
              <Text size="sm" fw={600}>
                {group.label}
              </Text>
              {group.sublabel && (
                <Text size="xs" c="dimmed" ff="monospace">
                  {group.sublabel}
                </Text>
              )}
              <Badge size="xs" variant="light" color="gray">
                {group.count}
              </Badge>
              {stats.length > 0 && (
                <Text size="xs" c="dimmed">
                  {stats.join(' · ')}
                </Text>
              )}
            </Group>
          </UnstyledButton>
        </div>
      </Table.Td>
    </Table.Tr>
  );
});

/**
 * Sizes the scroll area. On a wide screen it fills the viewport below it, leaving `reserve` px for the footer. On a
 * phone it is a bounded box (70% of the viewport), so the page above and below it can still be scrolled to.
 */
function useScrollHeight(reserve: number, phone: boolean): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(600);
  useLayoutEffect(() => {
    const measure = () => {
      const node = ref.current;
      if (node === null) {
        return;
      }
      if (phone) {
        setHeight(Math.max(320, Math.round(window.innerHeight * 0.7)));
        return;
      }
      const top = node.getBoundingClientRect().top + window.scrollY;
      setHeight(Math.max(420, Math.round(window.innerHeight - top - reserve)));
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => {
      window.removeEventListener('resize', measure);
      observer.disconnect();
    };
  }, [reserve, phone]);
  return [ref, height];
}

/** The model a key press acts on, and what to call it in a notification. */
async function copyModelId(model: EnrichedModel, host: HTMLElement) {
  const ok = await copyText(model.row.model_id, host);
  notifications.show(
    ok
      ? { message: `Copied ${model.row.model_id}`, color: 'teal', autoClose: 2000 }
      : { message: "Couldn't copy the model ID", color: 'red' },
  );
}

/**
 * The Models board. A virtualised table with a sticky header and pinned select and Model columns.
 *
 * The body is one tab stop: ArrowUp and ArrowDown (or j and k), Home, End, PageUp and PageDown move between rows;
 * Enter opens a model's details or folds a group; Space selects; c copies the model ID; ArrowRight and ArrowLeft
 * step through the row's own controls and tooltips, and Escape goes back to the row.
 */
export function ModelTable({
  rows,
  measureModels,
  visible,
  profile,
  sort,
  viewKey,
  onSort,
  selected,
  headerChecked,
  headerIndeterminate,
  headerDisabled,
  onToggleAll,
  onToggleGroup,
  handlers,
  emptyMessage,
  describedBy,
}: {
  rows: DisplayRow[];
  /** The rows the column widths are measured from: the whole list, so widths hold while filters change. */
  measureModels: EnrichedModel[];
  /** The columns the operator chose to show; select and Model always are. */
  visible: readonly ColumnId[];
  profile: UsageProfile;
  sort: SortState;
  /** Changes with the filters and the grouping; the table goes back to the top when it, or the sort, does. */
  viewKey?: string;
  onSort: (key: SortKey) => void;
  selected: ReadonlySet<number>;
  headerChecked: boolean;
  headerIndeterminate: boolean;
  headerDisabled: boolean;
  onToggleAll: () => void;
  onToggleGroup: (key: string) => void;
  handlers: RowHandlers;
  emptyMessage: string;
  /** The id of the line that says how many rows are shown and in what order. */
  describedBy?: string;
}) {
  const theme = useMantineTheme();
  const phone = useMediaQuery('(max-width: 48em)') ?? false;
  const coarse = useMediaQuery('(pointer: coarse)') ?? false;
  const [scrollRef, height] = useScrollHeight(72, phone);
  const columns = useMemo(() => visibleColumns(visible, phone), [visible, phone]);
  const fonts: FontStacks = useMemo(
    () => ({ sans: theme.fontFamily ?? 'sans-serif', mono: theme.fontFamilyMonospace ?? 'monospace' }),
    [theme.fontFamily, theme.fontFamilyMonospace],
  );
  const measured = useMemo(() => measureColumns(measureModels, fonts), [measureModels, fonts]);
  const [available, setAvailable] = useState(1200);
  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (node === null) {
      return undefined;
    }
    const measure = () => setAvailable(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [scrollRef]);
  const widths = useMemo(() => layoutColumns(measured, columns, available), [measured, columns, available]);
  const totalWidth = columns.reduce((sum, column) => sum + (widths[column.id] ?? column.min), 0);
  const tableWidth = Math.max(totalWidth, available);
  const minWidth = columns.reduce((sum, column) => sum + column.min, 0);
  const pins: Pins = useMemo(() => ({ select: 0, model: widths.select ?? COLUMNS[0].min }), [widths.select]);
  // The React Compiler isn't used in this build, and the rows are memoised by hand below.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i]?.kind === 'group' ? GROUP_ROW_HEIGHT : ROW_HEIGHT),
    getItemKey: (i) => rows[i]?.key ?? i,
    overscan: 10,
    paddingStart: HEADER_HEIGHT,
    scrollPaddingStart: HEADER_HEIGHT,
  });

  // Back to the top for another filter or sort. A live refresh can change the first row, and must not move the table.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [viewKey, sort.key, sort.dir, scrollRef]);

  // The row that holds the table's one tab stop, by key so it follows the row through a re-sort.
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const activeIndex = Math.max(
    0,
    rows.findIndex((entry) => entry.key === activeKey),
  );
  const pendingFocus = useRef<number | null>(null);

  const focusRendered = useCallback(
    (index: number) => {
      const node = scrollRef.current?.querySelector<HTMLElement>(`tr[data-row-index="${index}"]`);
      if (node) {
        node.focus({ preventScroll: true });
        return true;
      }
      return false;
    },
    [scrollRef],
  );

  const focusRow = useCallback(
    (index: number) => {
      if (rows.length === 0) {
        return;
      }
      const target = Math.min(rows.length - 1, Math.max(0, index));
      setActiveKey(rows[target].key);
      virtualizer.scrollToIndex(target, { align: 'auto' });
      // A row far away is not rendered yet; it takes focus once the scroll has drawn it.
      pendingFocus.current = focusRendered(target) ? null : target;
    },
    [rows, virtualizer, focusRendered],
  );

  useEffect(() => {
    if (pendingFocus.current !== null && focusRendered(pendingFocus.current)) {
      pendingFocus.current = null;
    }
  });

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const target = event.target as HTMLElement;
    const tr = target.closest<HTMLElement>('tr[data-row-index]');
    if (tr === null) {
      return;
    }
    const index = Number(tr.dataset.rowIndex);
    const entry = rows[index];
    const onRow = target === tr;
    const items = () =>
      [...tr.querySelectorAll<HTMLElement>(`[${ROW_ITEM}]`)].filter((item) => !item.matches(':disabled'));
    switch (event.key) {
      case 'ArrowDown':
      case 'j':
        focusRow(index + 1);
        break;
      case 'ArrowUp':
      case 'k':
        focusRow(index - 1);
        break;
      case 'PageDown':
        focusRow(index + PAGE_STEP);
        break;
      case 'PageUp':
        focusRow(index - PAGE_STEP);
        break;
      case 'Home':
        focusRow(0);
        break;
      case 'End':
        focusRow(rows.length - 1);
        break;
      case 'ArrowRight': {
        const list = items();
        const next = list[list.indexOf(target) + 1];
        if (next === undefined) {
          return;
        }
        next.focus();
        break;
      }
      case 'ArrowLeft': {
        if (onRow) {
          return;
        }
        const list = items();
        const position = list.indexOf(target);
        (position > 0 ? list[position - 1] : tr).focus();
        break;
      }
      case 'Escape':
        if (onRow) {
          return;
        }
        tr.focus();
        break;
      case 'Enter':
        if (!onRow || entry === undefined) {
          return;
        }
        if (entry.kind === 'group') {
          onToggleGroup(entry.group.key);
        } else {
          handlers.onOpen(entry.model.row.id);
        }
        break;
      case ' ':
        if (!onRow || entry?.kind !== 'model' || !entry.model.row.testable) {
          return;
        }
        handlers.onToggle(entry.model.row.id);
        break;
      case 'c':
        if (entry?.kind !== 'model') {
          return;
        }
        void copyModelId(entry.model, tr);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const items = virtualizer.getVirtualItems();
  const paddingTop = items.length > 0 ? items[0].start - HEADER_HEIGHT : 0;
  const paddingBottom = items.length > 0 ? virtualizer.getTotalSize() - items[items.length - 1].end : 0;
  // The tab stop is the active row when it is drawn; scrolled out of view, the first drawn row stands in for it.
  const tabStop = items.some((item) => item.index === activeIndex) ? activeIndex : (items[0]?.index ?? -1);
  const actionSize = coarse ? 32 : 24;

  return (
    <Card withBorder padding={0}>
      <div id="models-table" ref={scrollRef} style={{ height, overflow: 'auto' }}>
        <Table
          stickyHeader
          layout="fixed"
          miw={minWidth}
          verticalSpacing={6}
          horizontalSpacing="xs"
          highlightOnHover
          aria-label="Models"
          aria-rowcount={rows.length + 1}
          aria-describedby={describedBy}
          style={{ width: tableWidth }}
        >
          <colgroup>
            {columns.map((column) => (
              <col key={column.id} style={{ width: widths[column.id] ?? column.min }} />
            ))}
          </colgroup>
          <Table.Thead style={{ zIndex: 2 }}>
            <Table.Tr h={HEADER_HEIGHT} aria-rowindex={1}>
              {columns.map((column) => {
                if (column.id === 'select') {
                  return (
                    <Table.Th key={column.id} style={{ left: pins.select, zIndex: 1 }}>
                      <Checkbox
                        size="xs"
                        aria-label="Select all visible testable models"
                        checked={headerChecked}
                        indeterminate={headerIndeterminate}
                        disabled={headerDisabled}
                        onChange={onToggleAll}
                      />
                    </Table.Th>
                  );
                }
                const pinned: CSSProperties | undefined =
                  column.id === 'model'
                    ? {
                        left: pins.model,
                        zIndex: 1,
                        boxShadow: `inset 0 -1px 0 ${BORDER}, inset -1px 0 0 ${BORDER}`,
                      }
                    : undefined;
                if (column.id === 'released') {
                  return (
                    <Table.Th key={column.id} aria-sort={ariaSort(sort, ['release', 'firstSeen'])}>
                      <Group gap={6} wrap="nowrap">
                        <SortButton label="Released" sortKey="release" sort={sort} onSort={onSort} />
                        <SortButton label="Seen" sortKey="firstSeen" sort={sort} onSort={onSort} />
                      </Group>
                    </Table.Th>
                  );
                }
                const button = column.sort ? (
                  <SortButton label={column.label} sortKey={column.sort} sort={sort} onSort={onSort} />
                ) : (
                  column.label
                );
                return (
                  <Table.Th
                    key={column.id}
                    style={pinned}
                    aria-sort={column.sort ? ariaSort(sort, [column.sort]) : undefined}
                  >
                    {column.help ? (
                      <Tooltip label={column.help} multiline maw={300} withArrow>
                        {typeof button === 'string' ? <span>{button}</span> : button}
                      </Tooltip>
                    ) : (
                      button
                    )}
                  </Table.Th>
                );
              })}
            </Table.Tr>
          </Table.Thead>
          <RowTipsContext.Provider value={true}>
            <Table.Tbody
              onKeyDown={onKeyDown}
              onFocus={(event) => {
                const tr = (event.target as HTMLElement).closest<HTMLElement>('tr[data-row-index]');
                const entry = tr ? rows[Number(tr.dataset.rowIndex)] : undefined;
                if (entry !== undefined && entry.key !== activeKey) {
                  setActiveKey(entry.key);
                }
              }}
            >
              {paddingTop > 0 && (
                <tr aria-hidden role="presentation">
                  <td colSpan={columns.length} style={{ height: paddingTop, padding: 0, border: 0 }} />
                </tr>
              )}
              {items.map((item) => {
                const entry = rows[item.index];
                if (entry === undefined) {
                  return null;
                }
                return entry.kind === 'group' ? (
                  <GroupTr
                    key={item.key}
                    group={entry.group}
                    index={item.index}
                    span={columns.length}
                    tabStop={item.index === tabStop}
                    measure={virtualizer.measureElement}
                    onToggle={onToggleGroup}
                  />
                ) : (
                  <ModelTr
                    key={item.key}
                    model={entry.model}
                    profile={profile}
                    columns={columns}
                    pins={pins}
                    selected={selected.has(entry.model.row.id)}
                    index={item.index}
                    tabStop={item.index === tabStop}
                    actionSize={actionSize}
                    measure={virtualizer.measureElement}
                    handlers={handlers}
                  />
                );
              })}
              {paddingBottom > 0 && (
                <tr aria-hidden role="presentation">
                  <td colSpan={columns.length} style={{ height: paddingBottom, padding: 0, border: 0 }} />
                </tr>
              )}
            </Table.Tbody>
          </RowTipsContext.Provider>
        </Table>
        {rows.length === 0 && <EmptyState message={emptyMessage} />}
      </div>
    </Card>
  );
}
