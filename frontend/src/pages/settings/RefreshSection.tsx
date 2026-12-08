import { Card, NumberInput, SimpleGrid, Stack, Switch, Text, Title } from '@mantine/core';
import { ErrorState, LoadingState } from '../../components/DataState';
import { SaveBar } from './SaveBar';
import { toNumber, useSettingsDraft } from './useSettingsDraft';

export function RefreshSection() {
  const { query, value, update, dirty, changes, submit, saving, reset } = useSettingsDraft(['refresh']);

  if (query.isPending) {
    return <LoadingState />;
  }
  if (query.isError || value === null) {
    return (
      <ErrorState
        subject="the settings"
        message={`${query.error?.message ?? 'No answer from the server.'} Retry, or reload the page.`}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const { refresh } = value;

  const setRefresh = (patch: Partial<typeof refresh>) =>
    update((old) => ({ ...old, refresh: { ...old.refresh, ...patch } }));

  return (
    <Stack gap="lg">
      <Stack gap={4}>
        <Title order={2} size="h3">
          Refresh
        </Title>
        <Text size="sm" c="dimmed" maw="65ch">
          How often Vibonomics re-reads model lists, prices, balances and leaderboards. 0 turns a schedule off; the
          Refresh button on the Models page still works.
        </Text>
      </Stack>

      <Card withBorder padding="md">
        <Stack gap="md">
          <Title order={3} size="h4">
            Schedules
          </Title>
          {/* Inputs line up along the bottom of the row however far their descriptions wrap. */}
          <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="md" style={{ alignItems: 'end' }}>
            <NumberInput
              label="Models & prices"
              description="Hours between refreshes"
              min={0}
              step={1}
              decimalScale={2}
              suffix=" h"
              value={refresh.models_interval_hours}
              onChange={(next) => setRefresh({ models_interval_hours: toNumber(next) })}
            />
            <NumberInput
              label="Balances"
              description="Minutes between refreshes"
              min={0}
              step={5}
              suffix=" min"
              value={refresh.balances_interval_minutes}
              onChange={(next) => setRefresh({ balances_interval_minutes: toNumber(next) })}
            />
            <NumberInput
              label="Benchmarks"
              description="Hours between refreshes"
              min={0}
              step={1}
              decimalScale={2}
              suffix=" h"
              value={refresh.benchmarks_interval_hours}
              onChange={(next) => setRefresh({ benchmarks_interval_hours: toNumber(next) })}
            />
            <NumberInput
              label="Spend history"
              description="Hours between pulls"
              min={0}
              step={1}
              decimalScale={2}
              suffix=" h"
              value={refresh.usage_interval_hours}
              onChange={(next) => setRefresh({ usage_interval_hours: toNumber(next) })}
            />
          </SimpleGrid>
          <Text size="xs" c="dimmed" mt={-8}>
            Spend history needs an OpenRouter management key.
          </Text>
          <Switch
            label="Refresh on startup"
            description="Fetch everything a few seconds after Vibonomics starts"
            checked={refresh.refresh_on_startup}
            onChange={(event) => setRefresh({ refresh_on_startup: event.currentTarget.checked })}
          />
          <Switch
            label="Check OpenRouter endpoint discounts"
            description="Queries OpenRouter's per-provider endpoints to spot discounts and list each model's upstream providers. One extra request per paid model on every models refresh."
            checked={refresh.openrouter_endpoint_discounts}
            onChange={(event) => setRefresh({ openrouter_endpoint_discounts: event.currentTarget.checked })}
          />
        </Stack>
      </Card>

      <SaveBar dirty={dirty} changes={changes} saving={saving} onReset={reset} onSave={() => submit()} />
    </Stack>
  );
}
