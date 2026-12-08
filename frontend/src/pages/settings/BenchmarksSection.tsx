import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Checkbox,
  Group,
  Modal,
  Stack,
  Switch,
  Text,
  Title,
  Tooltip,
} from '@mantine/core';
import { ExternalLink, ListChecks, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BenchmarkSourceOut } from '../../api/types';
import { ErrorState, LoadingState } from '../../components/DataState';
import { SecretInput } from '../../components/SecretInput';
import { TipTarget } from '../../components/TipTarget';
import { relativeTime } from '../../lib/format';
import { ReviewUnmatchedModal } from './ReviewUnmatchedModal';
import { SaveBar } from './SaveBar';
import { useSettingsDraft } from './useSettingsDraft';

const DIMENSION_COLORS: Record<string, string> = { intelligence: 'blue', coding: 'teal', agentic: 'grape' };

/**
 * Said on a source that is switched on but has no key to fetch with. A key typed into the card and not saved yet does
 * not count: nothing is fetched until it is saved.
 */
function NoKeyWarning({ source }: { source: BenchmarkSourceOut }) {
  return (
    <Alert
      color="yellow"
      variant="light"
      py="xs"
      icon={<TriangleAlert size={16} />}
      title="Enabled, but no key: nothing will be fetched"
    >
      <Text size="sm" inherit>
        Paste the {source.key_label ?? 'key'} below and save, or switch the source off.
        {source.key_url && (
          <>
            {' '}
            <Anchor href={source.key_url} target="_blank" rel="noreferrer" inherit>
              Get a key
            </Anchor>
            .
          </>
        )}
      </Text>
    </Alert>
  );
}

function SourceCard({
  source,
  enabled,
  keyValue,
  onToggle,
  onKey,
}: {
  source: BenchmarkSourceOut;
  enabled: boolean;
  keyValue: string | null;
  onToggle: (enabled: boolean) => void;
  onKey: (value: string | null) => void;
}) {
  return (
    <Card withBorder padding="md">
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Stack gap={2}>
            <Group gap="xs">
              <Title order={3} size="h4">
                {source.name}
              </Title>
              <Anchor href={source.homepage} target="_blank" rel="noreferrer" aria-label={`${source.name} homepage`}>
                <ExternalLink size={14} />
              </Anchor>
              {source.terms_warning && (
                <Tooltip label={source.terms_warning} multiline maw={360} withArrow>
                  <TipTarget>
                    <Badge size="sm" color="orange" variant="light">
                      Terms apply
                    </Badge>
                  </TipTarget>
                </Tooltip>
              )}
            </Group>
            <Text size="sm">{source.description}</Text>
          </Stack>
          <Switch
            aria-label={`Enable ${source.name}`}
            checked={enabled}
            onChange={(e) => onToggle(e.currentTarget.checked)}
          />
        </Group>
        <Group gap={6}>
          {source.metrics.map((metric) => (
            <Tooltip key={metric.id} label={metric.description || metric.label} multiline maw={320} withArrow>
              <TipTarget>
                <Badge size="md" variant="light" color={DIMENSION_COLORS[metric.dimension] ?? 'gray'}>
                  {metric.label} ×{metric.weight}
                </Badge>
              </TipTarget>
            </Tooltip>
          ))}
        </Group>
        {enabled && source.requires_key && !source.key_set && !source.key_from_provider && (
          <NoKeyWarning source={source} />
        )}
        {source.requires_key && (
          <SecretInput
            label={source.key_label ?? 'API key'}
            description={
              source.key_url ? (
                <Anchor href={source.key_url} target="_blank" rel="noreferrer" size="xs">
                  Get a key
                </Anchor>
              ) : undefined
            }
            stored={source.key_set}
            fallback={source.key_from_provider ? "Not set: uses the provider's key" : undefined}
            value={keyValue}
            onChange={onKey}
          />
        )}
        <Text size="xs" c="dimmed">
          Licence: {source.license} · {source.attribution}
        </Text>
        <Text size="xs" c="dimmed">
          {source.records.toLocaleString()} rows · {source.matched.toLocaleString()} matched ·{' '}
          {source.fetched_at ? `fetched ${relativeTime(source.fetched_at)}` : 'not fetched yet'}
        </Text>
      </Stack>
    </Card>
  );
}

export function BenchmarksSection() {
  const { query, value, update, dirty, changes, submit, saving, reset } = useSettingsDraft(['benchmarks']);
  const [keys, setKeys] = useState<Record<string, string | null>>({});
  const [terms, setTerms] = useState<BenchmarkSourceOut | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  const sources = useMemo(() => query.data?.sources ?? [], [query.data]);
  const sourceNames = useMemo(() => new Map(sources.map((s) => [s.id, s.name])), [sources]);
  const keyEdits = Object.fromEntries(Object.entries(keys).filter(([, v]) => v !== null));
  const changed = dirty || Object.keys(keyEdits).length > 0;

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

  const enabledOf = (source: BenchmarkSourceOut) => value.benchmarks.sources[source.id]?.enabled ?? source.enabled;

  const setEnabled = (source: BenchmarkSourceOut, enabled: boolean, acknowledge = false) =>
    update((old) => ({
      ...old,
      benchmarks: {
        ...old.benchmarks,
        aa_terms_acknowledged: old.benchmarks.aa_terms_acknowledged || acknowledge,
        sources: {
          ...old.benchmarks.sources,
          [source.id]: { ...old.benchmarks.sources[source.id], enabled },
        },
      },
    }));

  return (
    <Stack gap="lg">
      <Stack gap={4}>
        <Title order={2} size="h3">
          Benchmarks
        </Title>
        <Text size="sm" c="dimmed" maw="65ch">
          Check each source&apos;s licence before enabling it.
        </Text>
      </Stack>

      <Group justify="flex-end">
        <Button variant="default" leftSection={<ListChecks size={16} />} onClick={() => setReviewing(true)}>
          Review unmatched
        </Button>
      </Group>

      {sources.map((source) => (
        <SourceCard
          key={source.id}
          source={source}
          enabled={enabledOf(source)}
          keyValue={keys[source.id] ?? null}
          onKey={(next) => setKeys((old) => ({ ...old, [source.id]: next }))}
          onToggle={(enabled) => {
            if (enabled && source.terms_warning && !value.benchmarks.aa_terms_acknowledged) {
              setAccepted(false);
              setTerms(source);
            } else {
              setEnabled(source, enabled);
            }
          }}
        />
      ))}

      <SaveBar
        dirty={changed}
        changes={changes + Object.keys(keyEdits).length}
        saving={saving}
        onReset={() => {
          reset();
          setKeys({});
        }}
        onSave={() => submit({ benchmarkKeys: keyEdits, onSaved: () => setKeys({}) })}
      />

      <Modal opened={terms !== null} onClose={() => setTerms(null)} title="Terms of use">
        <Stack gap="md">
          <Alert color="orange" icon={<TriangleAlert size={16} />}>
            {terms?.terms_warning}
          </Alert>
          <Checkbox
            label="I understand and accept responsibility"
            checked={accepted}
            onChange={(event) => setAccepted(event.currentTarget.checked)}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setTerms(null)}>
              Cancel
            </Button>
            <Button
              disabled={!accepted}
              onClick={() => {
                if (terms !== null) {
                  setEnabled(terms, true, true);
                }
                setTerms(null);
              }}
            >
              Enable
            </Button>
          </Group>
        </Stack>
      </Modal>

      <ReviewUnmatchedModal opened={reviewing} onClose={() => setReviewing(false)} sourceNames={sourceNames} />
    </Stack>
  );
}
