import { Badge, Card, Code, Group, Stack, Table, Text } from '@mantine/core';
import { useMemo } from 'react';
import { usePresetState } from '../../api/presets';
import { useSettings } from '../../api/settings';
import { fullSettings, type FullSettings, type PresetSettings, type PresetSlugState } from '../../api/types';
import { CopyIconButton } from '../../components/CopyIconButton';
import { ErrorState, LoadingState } from '../../components/DataState';
import { dateTime, relativeTime } from '../../lib/format';
import { itemSlug } from '../../lib/presets';
import { ModelLink } from '../settings/PresetParts';

const DIMENSIONS: Record<PresetSettings['dimension'], string> = {
  composite: 'overall score',
  intelligence: 'intelligence',
  coding: 'coding',
  agentic: 'agentic',
};

/** What a preset ranks by, in words: "Agentic coding, overall score". */
function rankedBy(item: PresetSettings, scoring: FullSettings['scoring']): string {
  const id = item.profile ?? scoring.default_profile;
  const profile = scoring.profiles.find((p) => p.id === id);
  return `${profile?.name || id || 'Default profile'}, ${DIMENSIONS[item.dimension]}`;
}

/** One row: a preset Vibonomics keeps, what a client calls it, and what it last wrote there. */
interface ReadOnlyRow {
  slug: string;
  rankedBy: string;
  adopted: boolean;
  last: PresetSlugState | undefined;
}

/** The rows a visitor sees, from the settings and the local record of writes; both are open to read. */
function readOnlyRows(settings: FullSettings, state: Record<string, PresetSlugState>): ReadOnlyRow[] {
  const seen = new Set<string>();
  const rows: ReadOnlyRow[] = [];
  for (const item of settings.presets.items) {
    const slug = itemSlug(item);
    if (slug === '' || seen.has(slug)) {
      continue;
    }
    seen.add(slug);
    rows.push({ slug, rankedBy: rankedBy(item, settings.scoring), adopted: item.adopted, last: state[slug] });
  }
  return rows;
}

function PointsAt({ row }: { row: ReadOnlyRow }) {
  const model = row.last?.model_id;
  if (model) {
    return (
      <Stack gap={0}>
        <Text size="sm">
          <ModelLink id={model} />
        </Text>
        <Text size="xs" c="dimmed" title={row.last?.applied_at ? dateTime(row.last.applied_at) : undefined}>
          {row.last?.version !== null && row.last?.version !== undefined ? `v${row.last.version}, ` : ''}
          written {relativeTime(row.last?.applied_at)}
        </Text>
      </Stack>
    );
  }
  return (
    <Text size="sm" c="dimmed">
      {row.adopted ? 'Adopted; not written by Vibonomics yet' : 'Not on OpenRouter yet'}
    </Text>
  );
}

/**
 * The Presets page for a visitor to an instance that is open to read: each preset Vibonomics keeps, the address to
 * use as a model, and the model it last wrote there. The preset catalogue (every config on the account) is the
 * owner's and is not asked for; the lead model comes from the local record of writes, which is open to read.
 */
export function PresetsReadOnly() {
  const settings = useSettings();
  const state = usePresetState();
  const rows = useMemo(
    () => (settings.data ? readOnlyRows(fullSettings(settings.data.settings), state.data?.slugs ?? {}) : []),
    [settings.data, state.data],
  );

  if (settings.isPending) {
    return <LoadingState />;
  }
  if (settings.isError) {
    return (
      <ErrorState
        subject="the presets"
        message={`${settings.error.message} Retry, or reload the page.`}
        onRetry={() => void settings.refetch()}
        retrying={settings.isFetching}
      />
    );
  }

  return (
    <Stack gap="md">
      {rows.length === 0 ? (
        <Text size="sm" c="dimmed">
          This instance keeps no presets yet.
        </Text>
      ) : (
        <Card withBorder padding={0}>
          <Table.ScrollContainer minWidth={640}>
            <Table verticalSpacing="xs" horizontalSpacing="md" aria-label="Presets">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Use as the model</Table.Th>
                  <Table.Th>Points at</Table.Th>
                  <Table.Th>Picks the best value for</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((row) => (
                  <Table.Tr key={row.slug}>
                    <Table.Td>
                      <Group gap={4} wrap="nowrap">
                        <Code>@preset/{row.slug}</Code>
                        <CopyIconButton value={`@preset/${row.slug}`} label={`Copy @preset/${row.slug}`} />
                        {row.adopted && (
                          <Badge size="sm" variant="light" color="gray">
                            adopted
                          </Badge>
                        )}
                      </Group>
                    </Table.Td>
                    <Table.Td>
                      <PointsAt row={row} />
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{row.rankedBy}</Text>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Card>
      )}
      {state.isError && (
        <Text size="sm" c="dimmed">
          What each preset points at could not be read ({state.error.message}). Reload the page to try again.
        </Text>
      )}
      <Text size="sm" c="dimmed" maw="65ch">
        &ldquo;Points at&rdquo; is the lead model Vibonomics last wrote; fallback models and providers are not shown
        here. Log in to see each preset&apos;s full lineup and its settings.
      </Text>
    </Stack>
  );
}
