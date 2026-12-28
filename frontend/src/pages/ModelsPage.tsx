import { Button, Group, Menu, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { ChevronDown, FlaskConical, History, RefreshCw, X } from 'lucide-react';
import { useCallback, useDeferredValue, useId, useMemo, useState } from 'react';
import { useEventStream } from '../api/eventStream';
import { useModels } from '../api/models';
import { useProviders } from '../api/providers';
import { useSettings } from '../api/settings';
import { useCanChange, useTriggerRefresh } from '../api/system';
import type { RefreshKind } from '../api/types';
import { ChangeOnly, ReadOnlyNote } from '../components/ChangeOnly';
import { ErrorState, LoadingState } from '../components/DataState';
import { ModelDetailsModal } from '../components/ModelDetailsModal';
import { BalancesStrip } from '../components/models/BalancesStrip';
import { ColumnMenu } from '../components/models/ColumnMenu';
import { COLUMNS_KEY, DEFAULT_VISIBLE, sanitizeColumns, type ColumnId } from '../components/models/columns';
import { ModelFiltersBar } from '../components/models/ModelFiltersBar';
import { ModelTable } from '../components/models/ModelTable';
import { TableLegend } from '../components/models/TableLegend';
import { RunTestsModal } from '../components/RunTestsModal';
import { SnippetModal } from '../components/SnippetModal';
import { TestRunsModal } from '../components/TestRunsModal';
import {
  applicableFilters,
  buildDisplayRows,
  DEFAULT_FILTERS,
  describeSort,
  enrichModels,
  foldOpenCodeOffers,
  hasOpenCodeKey,
  MODEL_FILTERS_KEY,
  nextSort,
  sanitizeFilters,
  migrateStoredFilters,
  sortModels,
  visibleModels,
  type ModelFilters,
  type SortKey,
} from '../lib/modelTable';
import { tickedProviders } from '../lib/providerFilter';
import { usePersistentState } from '../lib/usePersistentState';

const REFRESH_ITEMS: { label: string; kinds: RefreshKind[] }[] = [
  { label: 'Refresh everything', kinds: ['models', 'balances', 'benchmarks'] },
  { label: 'Models & prices', kinds: ['models'] },
  { label: 'Balances', kinds: ['balances'] },
  { label: 'Benchmarks', kinds: ['benchmarks'] },
];

function RefreshMenu() {
  const refresh = useTriggerRefresh();
  const { markRequested } = useEventStream();
  return (
    <ChangeOnly reason="Log in to refresh" noted>
      {(blocked) => (
        <Menu position="bottom-end" withinPortal disabled={blocked}>
          <Menu.Target>
            <Button
              variant="default"
              leftSection={<RefreshCw size={16} />}
              rightSection={<ChevronDown size={14} />}
              loading={refresh.isPending}
              disabled={blocked}
            >
              Refresh
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {REFRESH_ITEMS.map((item) => (
              <Menu.Item
                key={item.label}
                onClick={() => {
                  markRequested(item.kinds);
                  refresh.mutate(item.kinds, {
                    onError: (error) => notifications.show({ message: error.message, color: 'red' }),
                  });
                }}
              >
                {item.label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      )}
    </ChangeOnly>
  );
}

/** "2 selected · Test · Clear": only there while something is selected. */
function SelectionBar({ count, onTest, onClear }: { count: number; onTest: () => void; onClear: () => void }) {
  return (
    <Group gap="xs" wrap="nowrap" role="group" aria-label="Selected models">
      <Text size="sm" fw={500}>
        {count} selected
      </Text>
      <ChangeOnly reason="Log in to run tests">
        {(blocked) => (
          <Button size="xs" leftSection={<FlaskConical size={14} />} disabled={blocked} onClick={onTest}>
            Test
          </Button>
        )}
      </ChangeOnly>
      <Button size="xs" variant="subtle" color="gray" leftSection={<X size={14} />} onClick={onClear}>
        Clear
      </Button>
    </Group>
  );
}

export function ModelsPage() {
  const canChange = useCanChange();
  const models = useModels();
  // Balances, addresses and errors are the owner's; a visitor's filter options come from the models themselves.
  const providerList = useProviders(canChange);
  const providers = canChange ? providerList.data : undefined;
  const settings = useSettings();
  const countId = useId();

  // Runs before the filters are read below, on the first render only.
  useState(migrateStoredFilters);
  const [filters, setFilters] = usePersistentState<ModelFilters>(MODEL_FILTERS_KEY, DEFAULT_FILTERS, sanitizeFilters);
  const [columns, setColumns] = usePersistentState<ColumnId[]>(COLUMNS_KEY, DEFAULT_VISIBLE, sanitizeColumns);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [detailId, setDetailId] = useState<number | null>(null);
  const [snippetId, setSnippetId] = useState<number | null>(null);
  const [runTestsOpen, setRunTestsOpen] = useState(false);
  const [runsModal, setRunsModal] = useState<{ runId: number | null } | null>(null);

  const data = models.data;
  const profiles = useMemo(() => data?.profiles ?? [], [data]);
  const profile = useMemo(
    () =>
      profiles.find((p) => p.id === filters.profileId) ??
      profiles.find((p) => p.id === data?.default_profile) ??
      profiles[0],
    [profiles, filters.profileId, data?.default_profile],
  );

  const freeModelCost = settings.data?.settings.scoring?.free_model_cost ?? 0.01;
  const enriched = useMemo(
    () => (data && profile ? enrichModels(data.models, profile, { freeModelCost }) : []),
    [data, profile, freeModelCost],
  );
  // The column widths come from every model, not the filtered ones, so they hold still while the filters change.
  const measureModels = useMemo(() => foldOpenCodeOffers(enriched), [enriched]);

  const search = useDeferredValue(filters.search);
  const opencodeKey = hasOpenCodeKey(providers);
  const { chips, nonBatchOnly, providers: providerFilter, minContext, groupBy, sort } = filters;
  const { hideRestricted } = applicableFilters(filters, opencodeKey);
  const providerOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const provider of providers ?? []) {
      if (provider.enabled) {
        seen.set(String(provider.id), provider.name);
      }
    }
    for (const row of data?.models ?? []) {
      seen.set(String(row.provider_id), row.provider_name);
    }
    return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [providers, data]);

  // As the box ticks them: a saved id whose provider is gone filters nothing.
  const providerIds = useMemo(
    () =>
      tickedProviders(
        providerFilter,
        providerOptions.map((o) => o.value),
      ),
    [providerFilter, providerOptions],
  );
  // Filtered, with the Go copy of a model folded into its Console row while both providers are in view, and
  // ranked among the rows left: the count below and the value index must not include rows the table hides.
  const shown = useMemo(
    () =>
      visibleModels(enriched, {
        ...DEFAULT_FILTERS,
        search,
        chips,
        nonBatchOnly,
        hideRestricted,
        providers: providerIds,
        minContext,
      }),
    [enriched, search, chips, nonBatchOnly, hideRestricted, providerIds, minContext],
  );
  const viewKey = JSON.stringify([
    search,
    chips,
    nonBatchOnly,
    hideRestricted,
    providerIds,
    minContext,
    groupBy,
    profile?.id,
  ]);
  const sorted = useMemo(() => sortModels(shown, sort), [shown, sort]);
  const displayRows = useMemo(() => buildDisplayRows(sorted, groupBy, collapsed), [sorted, groupBy, collapsed]);

  const testableVisible = useMemo(() => shown.filter((m) => m.row.testable).map((m) => m.row.id), [shown]);
  const selectedVisible = testableVisible.filter((id) => selected.has(id)).length;

  const onSort = useCallback(
    (key: SortKey) => setFilters((old) => ({ ...old, sort: nextSort(old.sort, key) })),
    [setFilters],
  );

  const onToggle = useCallback(
    (id: number) =>
      setSelected((old) => {
        const next = new Set(old);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      }),
    [],
  );

  const onToggleAll = useCallback(() => {
    setSelected((old) => {
      const allSelected = testableVisible.length > 0 && testableVisible.every((id) => old.has(id));
      const next = new Set(old);
      for (const id of testableVisible) {
        if (allSelected) {
          next.delete(id);
        } else {
          next.add(id);
        }
      }
      return next;
    });
  }, [testableVisible]);

  const onToggleGroup = useCallback(
    (key: string) =>
      setCollapsed((old) => {
        const next = new Set(old);
        if (next.has(key)) {
          next.delete(key);
        } else {
          next.add(key);
        }
        return next;
      }),
    [],
  );

  const handlers = useMemo(() => ({ onToggle, onOpen: setDetailId, onConfig: setSnippetId }), [onToggle]);

  const selectedRows = useMemo(() => (data?.models ?? []).filter((row) => selected.has(row.id)), [data, selected]);

  // The $/task the table shows, by offer, so a test run can be costed before it starts (the judge included).
  const taskCosts = useMemo(() => {
    const costs = new Map<string, number | null>();
    for (const model of enriched) {
      costs.set(`${model.row.provider_id}:${model.row.model_id}`, model.taskCost);
    }
    return costs;
  }, [enriched]);
  const costPerTask = useCallback(
    (providerId: number, modelId: string) => taskCosts.get(`${providerId}:${modelId}`) ?? null,
    [taskCosts],
  );

  const attributions = useMemo(
    () =>
      (settings.data?.sources ?? [])
        .filter((source) => source.enabled)
        // The footer already says "Scores:", so the "Data:" or "Source:" each attribution opens with would repeat it.
        .map((source) => source.attribution.replace(/^(Data|Source):\s*/, '')),
    [settings.data],
  );

  return (
    <Stack gap="lg">
      <Group justify="space-between" gap="sm">
        <Title order={1} size="h2">
          Models
        </Title>
        <Group gap="sm">
          <ReadOnlyNote />
          <Button variant="default" leftSection={<History size={16} />} onClick={() => setRunsModal({ runId: null })}>
            Test runs
          </Button>
          <RefreshMenu />
        </Group>
      </Group>

      {providers && <BalancesStrip providers={providers} />}

      <ModelFiltersBar
        filters={filters}
        onChange={setFilters}
        profiles={profiles}
        profile={profile}
        providers={providerOptions}
        showHideRestricted={opencodeKey}
      />

      {models.isPending && <LoadingState label="Loading models…" />}
      {models.isError && <ErrorState message={models.error.message} />}
      {data && profile && (
        <Stack gap={6}>
          <Group justify="space-between" gap="sm" mih={30}>
            {selectedRows.length > 0 ? (
              <SelectionBar
                count={selectedRows.length}
                onTest={() => setRunTestsOpen(true)}
                onClear={() => setSelected(new Set())}
              />
            ) : (
              <span />
            )}
            <ColumnMenu visible={columns} onChange={setColumns} />
          </Group>
          <ModelTable
            rows={displayRows}
            measureModels={measureModels}
            visible={columns}
            profile={profile}
            sort={sort}
            viewKey={viewKey}
            onSort={onSort}
            selected={selected}
            headerChecked={testableVisible.length > 0 && selectedVisible === testableVisible.length}
            headerIndeterminate={selectedVisible > 0 && selectedVisible < testableVisible.length}
            headerDisabled={testableVisible.length === 0}
            onToggleAll={onToggleAll}
            onToggleGroup={onToggleGroup}
            handlers={handlers}
            describedBy={countId}
            emptyMessage={
              data.models.length === 0
                ? 'No models yet. Enable a provider in Settings or wait for the first refresh.'
                : 'No models match these filters.'
            }
          />
          <Text size="sm" c="dimmed" id={countId} aria-live="polite">
            Showing {shown.length.toLocaleString()} of {data.models.length.toLocaleString()} models,{' '}
            {describeSort(sort, profile.name)}
          </Text>
          <TableLegend />
          <Stack gap={2} maw="80ch" component="section" aria-label="Sources and licences">
            <Text size="xs" c="dimmed">
              Prices: provider APIs and pricing pages, models.dev
            </Text>
            {attributions.length > 0 && (
              <Text size="xs" c="dimmed">
                Scores: {attributions.join(' · ')}
              </Text>
            )}
          </Stack>
        </Stack>
      )}

      <ModelDetailsModal
        modelId={detailId}
        profile={profile}
        rankedModels={shown}
        freeModelCost={freeModelCost}
        onChangeModel={setDetailId}
        onClose={() => setDetailId(null)}
      />
      <SnippetModal modelId={snippetId} onClose={() => setSnippetId(null)} />
      <RunTestsModal
        opened={runTestsOpen}
        targets={selectedRows}
        costPerTask={costPerTask}
        onRemove={onToggle}
        onClose={() => setRunTestsOpen(false)}
        onStarted={(runId) => {
          setRunTestsOpen(false);
          setRunsModal({ runId });
        }}
      />
      <TestRunsModal
        opened={runsModal !== null}
        initialRunId={runsModal?.runId ?? null}
        onClose={() => setRunsModal(null)}
      />
    </Stack>
  );
}
