import { Anchor, Box, Button, Checkbox, Code, Group, Select, Stack, Text } from '@mantine/core';
import { ExternalLink } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useModelSnippets } from '../api/models';
import type { ModelDetail, SnippetOut } from '../api/types';
import {
  DEFAULT_ROUTE,
  initialRoute,
  pinnedTag,
  routeEndpoints,
  routeExplanation,
  routeGroups,
  routeQuery,
} from '../lib/routing';
import { usePersistentState } from '../lib/usePersistentState';
import { CopyIconButton } from './CopyIconButton';
import { EmptyState, ErrorState, LoadingState } from './DataState';

/**
 * A harness picker (OpenCode, curl…) with the config to paste and where it goes. An OpenRouter model also
 * gets a "Route via" choice: its cheapest or fastest provider, or one provider pinned.
 */
export function SnippetTabs({ detail }: { detail: ModelDetail }) {
  const { row } = detail;
  const endpoints = useMemo(() => routeEndpoints(detail.endpoints), [detail.endpoints]);
  const routable = row.provider_type === 'openrouter';
  const [route, setRoute] = useState(() => (routable ? initialRoute(row, endpoints) : DEFAULT_ROUTE));
  const [fallbacks, setFallbacks] = useState(false);
  const query = routable ? routeQuery(route, fallbacks) : null;
  const routed = useModelSnippets(row.id, query);

  let body;
  if (query === null) {
    body = <SnippetPanels snippets={detail.snippets} />;
  } else if (routed.isError) {
    body = <ErrorState message={routed.error.message} />;
  } else if (routed.data === undefined) {
    body = <LoadingState />;
  } else {
    body = (
      <Box style={{ opacity: routed.isFetching ? 0.5 : 1 }} aria-busy={routed.isFetching}>
        <SnippetPanels snippets={routed.data} />
      </Box>
    );
  }

  return (
    <Stack gap="md">
      {routable && (
        <Stack gap={6}>
          <Select
            label="Route via"
            data={routeGroups(row.model_id, endpoints)}
            value={route}
            onChange={(value) => value !== null && setRoute(value)}
            allowDeselect={false}
            searchable
            comboboxProps={{ withinPortal: true }}
          />
          {pinnedTag(route) !== null && (
            <Checkbox
              label="Allow fallbacks to other providers"
              checked={fallbacks}
              onChange={(event) => setFallbacks(event.currentTarget.checked)}
            />
          )}
          <Text size="xs" c="dimmed">
            {routeExplanation(route, fallbacks)}
          </Text>
        </Stack>
      )}
      {body}
    </Stack>
  );
}

/** Harnesses in rough order of how many people use them; the list follows it and anything new goes last. */
const HARNESS_ORDER = [
  'Claude Code',
  'OpenCode',
  'Codex CLI',
  'VS Code Copilot',
  'Cline',
  'Roo Code',
  'Kilo Code',
  'Continue',
  'Aider',
  'Aider (provider)',
  'Zed',
  'Crush',
  'Goose',
  'curl',
  'Python',
];

/** localStorage key for the snippets picked lately, most recent first. */
const SNIPPET_RECENT_KEY = 'vibonomics.snippets.recent';
const RECENT_COUNT = 4;

function sanitizeRecent(value: string[]): string[] {
  return Array.isArray(value) ? value.filter((id) => typeof id === 'string').slice(0, RECENT_COUNT) : [];
}

function rank(snippet: SnippetOut): number {
  const index = HARNESS_ORDER.indexOf(snippet.harness);
  return index === -1 ? HARNESS_ORDER.length : index;
}

/** Common harnesses first; the sort is stable, so a harness's own files keep the server's order. */
function orderSnippets(snippets: SnippetOut[]): SnippetOut[] {
  return [...snippets].sort((a, b) => rank(a) - rank(b));
}

/** A harness with two files (Claude Code's settings and its env) names the file too. */
function snippetLabel(snippet: SnippetOut, all: SnippetOut[]): string {
  const twins = all.filter((other) => other.harness === snippet.harness).length;
  return twins > 1 ? `${snippet.harness} · ${snippet.filename ?? snippet.title}` : snippet.harness;
}

/**
 * One harness at a time: a searchable list in order of common use, with the ones picked lately one click away.
 * The last pick is remembered, so the next model opens on the same harness.
 */
function SnippetPanels({ snippets }: { snippets: SnippetOut[] }) {
  const [recent, setRecent] = usePersistentState<string[]>(SNIPPET_RECENT_KEY, [], sanitizeRecent);
  const [picked, setPicked] = useState<string | null>(null);
  const ordered = useMemo(() => orderSnippets(snippets), [snippets]);
  if (snippets.length === 0) {
    return <EmptyState message="No config snippets for this provider." />;
  }
  const has = (id: string | null | undefined): id is string => ordered.some((snippet) => snippet.id === id);
  // A new route can drop a file (Aider's second one); fall back rather than show nothing.
  const active = has(picked) ? picked : (recent.find(has) ?? ordered[0].id);
  const snippet = ordered.find((entry) => entry.id === active) ?? ordered[0];
  const choose = (id: string) => {
    setPicked(id);
    setRecent((old) => [id, ...old.filter((entry) => entry !== id)].slice(0, RECENT_COUNT));
  };
  const recentHere = recent.filter(has);
  const quick = recentHere.length > 0 ? recentHere : ordered.slice(0, RECENT_COUNT).map((entry) => entry.id);
  return (
    <Stack gap="md">
      <Stack gap={6}>
        <Select
          label="Harness"
          data={ordered.map((entry) => ({ value: entry.id, label: snippetLabel(entry, ordered) }))}
          value={snippet.id}
          onChange={(value) => value !== null && choose(value)}
          allowDeselect={false}
          searchable
          nothingFoundMessage="No harness by that name"
          comboboxProps={{ withinPortal: true }}
        />
        {ordered.length > 1 && (
          <Group gap={6} role="group" aria-label={recentHere.length > 0 ? 'Recent harnesses' : 'Common harnesses'}>
            <Text size="xs" c="dimmed">
              {recentHere.length > 0 ? 'Recent:' : 'Common:'}
            </Text>
            {quick.map((id) => {
              const entry = ordered.find((other) => other.id === id);
              return entry === undefined ? null : (
                <Button
                  key={id}
                  size="compact-xs"
                  variant={id === snippet.id ? 'light' : 'default'}
                  aria-pressed={id === snippet.id}
                  onClick={() => choose(id)}
                >
                  {snippetLabel(entry, ordered)}
                </Button>
              );
            })}
          </Group>
        )}
      </Stack>
      <SnippetPanel snippet={snippet} />
    </Stack>
  );
}

function SnippetPanel({ snippet }: { snippet: SnippetOut }) {
  return (
    <Stack gap="sm">
      {snippet.notes && (
        <Text size="sm" c="dimmed">
          {snippet.notes}
        </Text>
      )}
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm" fw={500}>
          {snippet.filename ? <Code>{snippet.filename}</Code> : snippet.title}
        </Text>
        {snippet.docs_url && (
          <Anchor href={snippet.docs_url} target="_blank" rel="noreferrer" size="sm">
            <Group gap={4} wrap="nowrap">
              Docs <ExternalLink size={12} />
            </Group>
          </Anchor>
        )}
      </Group>
      <Box pos="relative">
        <Code block style={{ whiteSpace: 'pre', overflowX: 'auto', paddingRight: 40 }}>
          {snippet.content}
        </Code>
        <Box pos="absolute" top={6} right={6}>
          <CopyIconButton value={snippet.content} label={`Copy ${snippet.filename ?? snippet.title}`} />
        </Box>
      </Box>
      <Text size="xs" c="dimmed">
        Snippets never contain your API key; set the environment variable they reference.
      </Text>
    </Stack>
  );
}
