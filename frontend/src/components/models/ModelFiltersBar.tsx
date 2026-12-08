import {
  Box,
  Button,
  Chip,
  Collapse,
  Group,
  Kbd,
  MultiSelect,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useDisclosure, useHotkeys, useMediaQuery } from '@mantine/hooks';
import { ChevronDown, ChevronUp, CircleQuestionMark, Search, SlidersHorizontal } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import type { UsageProfile } from '../../api/types';
import { compactTokens } from '../../lib/format';
import { activeFilterCount, GROUP_OPTIONS, QUICK_FILTERS, type ModelFilters } from '../../lib/modelTable';
import { profileFormula } from '../../lib/pricing';
import { Tip } from './Tip';

const CONTEXT_OPTIONS = [
  { value: '0', label: 'Any' },
  { value: '32000', label: '32k' },
  { value: '128000', label: '128k' },
  { value: '200000', label: '200k' },
  { value: '1000000', label: '1M' },
];

function ProfileHelp({ profile }: { profile: UsageProfile | undefined }) {
  return (
    <Tip
      maw={340}
      label={
        <Stack gap={4}>
          <Text size="xs">
            The blended price folds input, output and cached-input prices into one $/1M figure using the profile&apos;s
            input:output weights and cache hit rate. $/task and value use the profile&apos;s typical task size.
          </Text>
          {profile && (
            <Text size="xs">
              {profile.name}: {profileFormula(profile)}; a task is {compactTokens(profile.task_input_tokens)} input +{' '}
              {compactTokens(profile.task_output_tokens)} output tokens.
            </Text>
          )}
        </Stack>
      }
    >
      <CircleQuestionMark size={13} role="img" aria-label="About usage profiles" />
    </Tip>
  );
}

/**
 * A chip with an explanation. The tooltip sits on a wrapper, not the chip, so it is placed beside the chip; it still
 * opens when the chip's own input takes keyboard focus, because focus events bubble to the wrapper.
 */
function ExplainedChip({ help, children }: { help: string; children: ReactNode }) {
  return (
    <Tooltip multiline maw={320} withArrow label={help}>
      <span style={{ display: 'inline-flex' }}>{children}</span>
    </Tooltip>
  );
}

/** Whether focus is inside a modal: `/` must not pull it out to the search behind. */
function busyElsewhere(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.closest('[role="dialog"]') !== null;
}

export function ModelFiltersBar({
  filters,
  onChange,
  profiles,
  profile,
  providers,
  showHideRestricted = false,
}: {
  filters: ModelFilters;
  onChange: (update: (old: ModelFilters) => ModelFilters) => void;
  profiles: UsageProfile[];
  profile: UsageProfile | undefined;
  providers: { value: string; label: string }[];
  /** Offer "Hide OpenCode-only". The page passes true only while an enabled OpenCode provider has a key. */
  showHideRestricted?: boolean;
}) {
  const phone = useMediaQuery('(max-width: 48em)') ?? false;
  const [open, { toggle }] = useDisclosure(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const panelId = useId();
  // `/` focuses the search, as on most sites with one. useHotkeys already ignores keys typed into a field.
  useHotkeys([
    [
      '/',
      () => {
        if (!busyElsewhere()) {
          searchRef.current?.focus();
          searchRef.current?.select();
        }
      },
    ],
  ]);
  const count = activeFilterCount(filters, showHideRestricted);
  const full = (width: number) => ({ base: '100%', sm: width });

  const search = (
    <TextInput
      ref={searchRef}
      label="Search"
      placeholder="Name, id, provider, creator"
      leftSection={<Search size={14} />}
      rightSection={phone ? undefined : <Kbd size="xs">/</Kbd>}
      aria-keyshortcuts="/"
      w={phone ? '100%' : 220}
      value={filters.search}
      onChange={(event) => {
        const value = event.currentTarget.value;
        onChange((old) => ({ ...old, search: value }));
      }}
    />
  );

  const selects = (
    <>
      <MultiSelect
        label="Providers"
        placeholder={filters.providers.length === 0 ? 'All' : undefined}
        data={providers}
        w={full(220)}
        clearable
        searchable
        value={filters.providers}
        onChange={(value) => onChange((old) => ({ ...old, providers: value }))}
      />
      <Select
        label="Group by"
        data={GROUP_OPTIONS.map((option) => ({ ...option }))}
        w={full(160)}
        allowDeselect={false}
        value={filters.groupBy}
        onChange={(value) => onChange((old) => ({ ...old, groupBy: value ?? 'none' }))}
      />
      <Select
        label={
          <Group gap={4} wrap="nowrap" component="span">
            Usage profile <ProfileHelp profile={profile} />
          </Group>
        }
        data={profiles.map((p) => ({ value: p.id, label: p.name }))}
        w={full(200)}
        allowDeselect={false}
        value={profile?.id ?? null}
        onChange={(value) => onChange((old) => ({ ...old, profileId: value }))}
      />
      <Select
        label="Min context"
        data={CONTEXT_OPTIONS}
        w={full(140)}
        allowDeselect={false}
        value={String(filters.minContext)}
        onChange={(value) => onChange((old) => ({ ...old, minContext: Number(value ?? 0) }))}
      />
    </>
  );

  const chips = (
    <Group gap="xs">
      <ExplainedChip help="Hides the batch-API copies of models (ids ending :batch). They are priced for asynchronous batch jobs, not live requests.">
        <Chip
          checked={filters.nonBatchOnly}
          onChange={(nonBatchOnly) => onChange((old) => ({ ...old, nonBatchOnly }))}
          size="xs"
          variant="light"
        >
          Non-batch only
        </Chip>
      </ExplainedChip>
      <Chip.Group multiple value={filters.chips} onChange={(value) => onChange((old) => ({ ...old, chips: value }))}>
        {QUICK_FILTERS.map((chip) => (
          <Chip key={chip.value} value={chip.value} size="xs" variant="light">
            {chip.label}
          </Chip>
        ))}
      </Chip.Group>
      {showHideRestricted && (
        <ExplainedChip help="Hides free OpenCode models that only the OpenCode client can call. Any other harness gets HTTP 403 for them, even with your key.">
          <Chip
            checked={filters.hideRestricted}
            onChange={(hideRestricted) => onChange((old) => ({ ...old, hideRestricted }))}
            size="xs"
            variant="light"
          >
            Hide OpenCode-only
          </Chip>
        </ExplainedChip>
      )}
    </Group>
  );

  if (phone) {
    return (
      <Stack gap="sm">
        <Group gap="xs" wrap="nowrap" align="flex-end">
          <Box style={{ flex: 1, minWidth: 0 }}>{search}</Box>
          <Button
            variant="default"
            leftSection={<SlidersHorizontal size={16} />}
            rightSection={open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            aria-expanded={open}
            aria-controls={panelId}
            onClick={toggle}
          >
            Filters ({count})
          </Button>
        </Group>
        <Collapse expanded={open} id={panelId}>
          <Stack gap="sm">
            {selects}
            {chips}
          </Stack>
        </Collapse>
      </Stack>
    );
  }

  return (
    <Stack gap="sm">
      <Group align="flex-end" gap="sm">
        {search}
        {selects}
      </Group>
      {chips}
    </Stack>
  );
}
