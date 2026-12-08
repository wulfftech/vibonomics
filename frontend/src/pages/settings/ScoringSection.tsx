import {
  ActionIcon,
  Anchor,
  Button,
  Card,
  Group,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { Info, Plus, X } from 'lucide-react';
import type { UsageProfile } from '../../api/types';
import { ErrorState, LoadingState } from '../../components/DataState';
import { TipTarget } from '../../components/TipTarget';
import { DOCS } from '../../lib/docsLinks';
import { SaveBar } from './SaveBar';
import { toNumber, useSettingsDraft } from './useSettingsDraft';

const WEIGHTS = [
  { key: 'intelligence_weight', label: 'Intelligence', description: 'Knowledge and reasoning leaderboards' },
  { key: 'coding_weight', label: 'Coding', description: 'Code and software-engineering benchmarks' },
  { key: 'agentic_weight', label: 'Agentic', description: 'Tool use and multi-step tasks' },
  {
    key: 'own_tests_weight',
    label: 'Vibonomics tests',
    description: 'Your own test results, inside coding and agentic',
    detail: 'No effect on a model whose own score is preferred (under Your own tests).',
  },
] as const;

/** A field description with an information icon whose tooltip carries the longer explanation. */
function DescriptionWithTip({ text, label, tip }: { text: string; label: string; tip: string }) {
  return (
    <>
      {text}{' '}
      <Tooltip label={tip} multiline maw={320} withArrow>
        <TipTarget label={`More about ${label}`} style={{ verticalAlign: '-2px' }}>
          <Info size={12} aria-hidden />
        </TipTarget>
      </Tooltip>
    </>
  );
}

const MIN_TASKS = 1;
const MAX_TASKS = 200;
const DEFAULT_MIN_TASKS = 5;

/** The server refuses anything outside 1..200, so a value typed or pasted outside it is pulled in here. */
function clampTasks(value: number): number {
  return Math.min(MAX_TASKS, Math.max(MIN_TASKS, Math.round(value)));
}

function slug(name: string, taken: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'profile';
  let id = base;
  for (let n = 2; taken.has(id); n += 1) {
    id = `${base}-${n}`;
  }
  return id;
}

export function ScoringSection() {
  const { query, value, update, dirty, changes, submit, saving, reset } = useSettingsDraft(['scoring']);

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
  const scoring = value.scoring;
  const profiles = scoring.profiles;

  const setProfile = (index: number, patch: Partial<UsageProfile>) =>
    update((old) => ({
      ...old,
      scoring: {
        ...old.scoring,
        profiles: old.scoring.profiles.map((p, i) => (i === index ? { ...p, ...patch } : p)),
      },
    }));

  const addProfile = () =>
    update((old) => {
      const taken = new Set(old.scoring.profiles.map((p) => p.id));
      return {
        ...old,
        scoring: {
          ...old.scoring,
          profiles: [
            ...old.scoring.profiles,
            {
              id: slug('custom', taken),
              name: 'Custom',
              input_weight: 3,
              output_weight: 1,
              cache_hit_rate: 0,
              task_input_tokens: 30000,
              task_output_tokens: 10000,
            },
          ],
        },
      };
    });

  const removeProfile = (index: number) =>
    update((old) => {
      const next = old.scoring.profiles.filter((_, i) => i !== index);
      const removed = old.scoring.profiles[index];
      return {
        ...old,
        scoring: {
          ...old.scoring,
          profiles: next,
          default_profile:
            removed?.id === old.scoring.default_profile ? (next[0]?.id ?? '') : old.scoring.default_profile,
        },
      };
    });

  const invalid =
    profiles.length === 0 || profiles.some((p) => p.name.trim() === '' || p.input_weight + p.output_weight <= 0);

  return (
    <Stack gap="lg">
      <Stack gap={4}>
        <Title order={2} size="h3">
          Scoring
        </Title>
        <Anchor href={DOCS.scores} target="_blank" rel="noreferrer" size="sm">
          How scores work
        </Anchor>
      </Stack>

      <Card withBorder padding="md">
        <Stack gap="sm">
          <Title order={3} size="h4">
            Weights
          </Title>
          {/* Inputs line up along the bottom of the row however far their descriptions wrap. */}
          <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="md" style={{ alignItems: 'end' }}>
            {WEIGHTS.map((weight) => (
              <NumberInput
                key={weight.key}
                label={weight.label}
                description={
                  'detail' in weight ? (
                    <DescriptionWithTip text={weight.description} label={weight.label} tip={weight.detail} />
                  ) : (
                    weight.description
                  )
                }
                min={0}
                step={0.05}
                decimalScale={3}
                value={scoring[weight.key]}
                onChange={(next) =>
                  update((old) => ({ ...old, scoring: { ...old.scoring, [weight.key]: toNumber(next) } }))
                }
              />
            ))}
          </SimpleGrid>
          <Text size="xs" c="dimmed">
            Relative; they need not add up to 1.
          </Text>
        </Stack>
      </Card>

      <Card withBorder padding="md">
        <Stack gap="sm">
          <Title order={3} size="h4">
            Your own tests
          </Title>
          <Switch
            label="Prefer my own test scores"
            description="Coding and agentic become your own test score alone, without third-party benchmarks. Intelligence stays as computed."
            checked={scoring.prefer_own_tests}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              update((old) => ({ ...old, scoring: { ...old.scoring, prefer_own_tests: checked } }));
            }}
          />
          <NumberInput
            label="Fewest graded tasks"
            description="Minimum graded results, summed over providers, before a model's own score replaces coding and agentic. 1–200."
            min={MIN_TASKS}
            max={MAX_TASKS}
            allowDecimal={false}
            w={260}
            disabled={!scoring.prefer_own_tests}
            value={scoring.prefer_own_tests_min_tasks}
            onChange={(next) =>
              update((old) => ({
                ...old,
                scoring: { ...old.scoring, prefer_own_tests_min_tasks: clampTasks(toNumber(next, DEFAULT_MIN_TASKS)) },
              }))
            }
          />
        </Stack>
      </Card>

      <Card withBorder padding="md">
        <Stack gap="sm">
          <Title order={3} size="h4">
            Free models and value
          </Title>
          <NumberInput
            label="Assumed blended cost for free models"
            description="USD per 1M tokens used to value free models. 0 = infinite value."
            min={0}
            step={0.01}
            decimalScale={3}
            value={scoring.free_model_cost}
            onChange={(next) =>
              update((old) => ({ ...old, scoring: { ...old.scoring, free_model_cost: toNumber(next) } }))
            }
          />
        </Stack>
      </Card>

      <Card withBorder padding="md">
        <Stack gap="sm">
          <Group justify="space-between">
            <Title order={3} size="h4">
              Usage profiles
            </Title>
            <Button variant="light" size="xs" leftSection={<Plus size={14} />} onClick={addProfile}>
              Add profile
            </Button>
          </Group>
          <Anchor href={DOCS.costAndValue} target="_blank" rel="noreferrer" size="sm">
            How cost and value work
          </Anchor>
          <Table.ScrollContainer minWidth={820}>
            <Table verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Name</Table.Th>
                  <Table.Th w={110}>Input weight</Table.Th>
                  <Table.Th w={110}>Output weight</Table.Th>
                  <Table.Th w={110}>Cache hit %</Table.Th>
                  <Table.Th w={150}>Task input tokens</Table.Th>
                  <Table.Th w={150}>Task output tokens</Table.Th>
                  <Table.Th w={44} />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {profiles.map((profile, index) => (
                  <Table.Tr key={profile.id}>
                    <Table.Td>
                      <TextInput
                        size="xs"
                        aria-label="Profile name"
                        value={profile.name}
                        error={profile.name.trim() === ''}
                        onChange={(event) => setProfile(index, { name: event.currentTarget.value })}
                      />
                    </Table.Td>
                    <Table.Td>
                      <NumberInput
                        size="xs"
                        aria-label="Input weight"
                        min={0}
                        value={profile.input_weight}
                        onChange={(next) => setProfile(index, { input_weight: toNumber(next) })}
                      />
                    </Table.Td>
                    <Table.Td>
                      <NumberInput
                        size="xs"
                        aria-label="Output weight"
                        min={0}
                        value={profile.output_weight}
                        onChange={(next) => setProfile(index, { output_weight: toNumber(next) })}
                      />
                    </Table.Td>
                    <Table.Td>
                      <NumberInput
                        size="xs"
                        aria-label="Cache hit rate"
                        min={0}
                        max={100}
                        suffix="%"
                        value={Math.round(profile.cache_hit_rate * 1000) / 10}
                        onChange={(next) =>
                          setProfile(index, { cache_hit_rate: Math.min(1, Math.max(0, toNumber(next) / 100)) })
                        }
                      />
                    </Table.Td>
                    <Table.Td>
                      <NumberInput
                        size="xs"
                        aria-label="Task input tokens"
                        min={0}
                        step={1000}
                        thousandSeparator=","
                        value={profile.task_input_tokens}
                        onChange={(next) => setProfile(index, { task_input_tokens: Math.round(toNumber(next)) })}
                      />
                    </Table.Td>
                    <Table.Td>
                      <NumberInput
                        size="xs"
                        aria-label="Task output tokens"
                        min={0}
                        step={1000}
                        thousandSeparator=","
                        value={profile.task_output_tokens}
                        onChange={(next) => setProfile(index, { task_output_tokens: Math.round(toNumber(next)) })}
                      />
                    </Table.Td>
                    <Table.Td>
                      <Tooltip label={profiles.length <= 1 ? 'At least one profile is required' : 'Remove'}>
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          aria-label={`Remove ${profile.name}`}
                          disabled={profiles.length <= 1}
                          onClick={() => removeProfile(index)}
                        >
                          <X size={16} />
                        </ActionIcon>
                      </Tooltip>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          <Select
            label="Default profile"
            description="Used on the Models page until someone picks another one"
            w={260}
            data={profiles.map((p) => ({ value: p.id, label: p.name || p.id }))}
            value={profiles.some((p) => p.id === scoring.default_profile) ? scoring.default_profile : null}
            allowDeselect={false}
            onChange={(next) =>
              update((old) => ({
                ...old,
                scoring: { ...old.scoring, default_profile: next ?? old.scoring.default_profile },
              }))
            }
          />
        </Stack>
      </Card>

      <SaveBar
        dirty={dirty}
        changes={changes}
        canSave={!invalid}
        saving={saving}
        onReset={reset}
        onSave={() => submit()}
      />
    </Stack>
  );
}
