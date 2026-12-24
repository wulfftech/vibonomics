import { Flex, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { isUnauthorized, usePresetCatalog, usePresetInspect, usePresetState, useSyncPresets } from '../../api/presets';
import { hasOpenRouterKey, useProviders } from '../../api/providers';
import { fullSettings, PRESET_DEFAULTS, type FullSettings, type PresetSettings } from '../../api/types';
import { ErrorState, LoadingState } from '../../components/DataState';
import { usePersistentState } from '../../lib/usePersistentState';
import {
  GLOBAL_KEY,
  hasGuardrailProblems,
  presetPath,
  PRESETS_PATH,
  itemSlug,
  presetEntries,
  presetSlug,
} from '../../lib/presets';
import { AdoptPresetModal } from './AdoptPresetModal';
import { GlobalPresetSettings } from './GlobalPresetSettings';
import { NewPresetModal } from './NewPresetModal';
import { PresetEditor } from './PresetEditor';
import { PresetInspector } from './PresetInspector';
import { PresetsReadOnly } from '../presets/PresetsReadOnly';
import { PresetsPanel, type CatalogView } from './PresetsPanel';
import { SaveBar } from './SaveBar';
import type { TemplateSource } from './TemplatePicker';
import { usePresetUpdate } from './usePresetUpdate';
import { useSettingsDraft } from './useSettingsDraft';

/** Vibonomics keeps at most this many presets; the backend refuses more. */
const MAX_PRESETS = 20;

type Presets = FullSettings['presets'];

const withItem = (presets: Presets, item: PresetSettings): Presets => ({
  ...presets,
  items: [...presets.items.filter((i) => itemSlug(i) !== itemSlug(item)), item],
});

/**
 * The operator's side of the Presets page: the presets on the OpenRouter account, the editor of each one Vibonomics
 * keeps up to date, Preview and Apply, Inspect and Adopt, and the settings every preset shares. The preset that is
 * open is in the address (`/presets/<slug>`); `/presets` alone opens the one that was open last.
 */
export function PresetsManager() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const draft = useSettingsDraft(['presets']);
  const catalog = usePresetCatalog();
  const state = usePresetState();
  const providers = useProviders();
  const update = usePresetUpdate();
  const sync = useSyncPresets();
  const [remembered, remember] = usePersistentState<string>('vibonomics.presets.selected', GLOBAL_KEY);
  const selected = slug ?? GLOBAL_KEY;
  const setSelected = (key: string) => {
    remember(key);
    void navigate(presetPath(key));
  };

  // Coming back to /presets reopens the preset that was open last.
  useEffect(() => {
    if (slug === undefined && remembered !== GLOBAL_KEY) {
      void navigate(presetPath(remembered), { replace: true });
    }
  }, [slug, remembered, navigate]);
  const [adopting, setAdopting] = useState('');
  const [adoptOpen, adoptModal] = useDisclosure(false);
  const [newOpen, newModal] = useDisclosure(false);

  const presets = draft.value?.presets;
  const savedItems = useMemo(
    () => (draft.query.data ? fullSettings(draft.query.data.settings).presets.items : []),
    [draft.query.data],
  );
  const entries = useMemo(
    () => presetEntries(catalog.data?.presets ?? [], presets?.items ?? []),
    [catalog.data?.presets, presets?.items],
  );
  const unsaved = useMemo(() => {
    const was = new Map(savedItems.map((item) => [itemSlug(item), JSON.stringify(item)]));
    return new Set(
      (presets?.items ?? []).filter((item) => was.get(itemSlug(item)) !== JSON.stringify(item)).map(itemSlug),
    );
  }, [savedItems, presets?.items]);

  // The global blocklists apply to every preset, so an unsaved edit to them leaves none of them as saved.
  const sharedUnsaved = useMemo(() => {
    const saved = draft.query.data ? fullSettings(draft.query.data.settings).presets : undefined;
    const lists = (of: Presets | undefined) => JSON.stringify([of?.blocked_models, of?.blocked_providers]);
    return lists(saved) !== lists(presets);
  }, [draft.query.data, presets]);

  const entry = selected === GLOBAL_KEY ? null : (entries.find((e) => e.slug === selected) ?? null);
  const inspected = entry !== null && entry.item === null && entry.catalog !== null ? entry.slug : '';
  const inspect = usePresetInspect(inspected, inspected !== '');

  // The session ran out after the page decided this browser could change things: show what a visitor sees.
  if (catalog.isError && isUnauthorized(catalog.error)) {
    return <PresetsReadOnly />;
  }
  if (draft.query.isPending) {
    return <LoadingState />;
  }
  // Only without any data: a failed background refresh must not take the form, and the edits in it, away.
  if (draft.value === null || presets === undefined) {
    return (
      <ErrorState
        subject="the preset settings"
        message={`${draft.query.error?.message ?? 'No answer from the server.'} Retry, or reload the page.`}
        onRetry={() => void draft.query.refetch()}
        retrying={draft.query.isFetching}
      />
    );
  }
  const { scoring } = draft.value;

  const setPresets = (change: (old: Presets) => Presets) =>
    draft.update((old) => ({ ...old, presets: change(old.presets) }));
  const addItem = (item: PresetSettings) => {
    setPresets((old) => withItem(old, item));
    setSelected(itemSlug(item));
  };

  const catalogView: CatalogView = {
    data: catalog.data,
    loading: catalog.isPending,
    failure: catalog.isError ? catalog.error.message : null,
  };
  // No key, or no list: nothing on the account can be read, so there is nothing to start from or add yet.
  const keyMissing = hasOpenRouterKey(providers.data) === false;
  const listProblem = keyMissing
    ? "No OpenRouter API key, so your presets can't be read."
    : catalog.isError
      ? catalog.error.message
      : catalog.data !== undefined && catalog.data.presets.length === 0
        ? catalog.data.error
        : null;
  const templates: TemplateSource = {
    presets: catalog.data?.presets ?? [],
    problem: listProblem,
    loading: catalog.isPending,
  };

  const item = entry?.item ?? null;
  const pushesSaved = entry !== null && item !== null && item.enabled && unsaved.has(entry.slug);
  // Save writes every preset in the draft, so a guardrail left unfinished on any of them holds it back.
  const unfinished = presets.items.filter((i) => hasGuardrailProblems(i.guardrails)).map(itemSlug);
  // A fragment, not a box: the bar sticks to the bottom of the window only while its container runs past it.
  const saveBar = (
    <>
      {unfinished.length > 0 && (
        <Text size="xs" c="dimmed" ta="right">
          Save is off: fix the guardrails of {unfinished.join(', ')}, or set them to Leave or Remove.
        </Text>
      )}
      <SaveBar
        dirty={draft.dirty}
        changes={draft.changes}
        guardWithin={PRESETS_PATH}
        // Saving with writing on also plans from the saved settings and applies that plan, so the button says so.
        saveLabel={pushesSaved ? 'Save and write to OpenRouter' : 'Save'}
        canSave={unfinished.length === 0}
        saving={draft.saving}
        onReset={draft.reset}
        onSave={() => draft.submit({ onSaved: pushesSaved ? () => update.pushSaved(entry.slug) : undefined })}
      />
    </>
  );

  let pane: ReactNode;
  if (entry === null) {
    pane =
      selected !== GLOBAL_KEY && catalog.isPending ? (
        <LoadingState />
      ) : (
        <GlobalPresetSettings
          presets={presets}
          onChange={(patch) => setPresets((old) => ({ ...old, ...patch }))}
          saveBar={saveBar}
        />
      );
  } else if (item !== null) {
    pane = (
      <PresetEditor
        entry={entry}
        item={item}
        scoring={scoring}
        templates={templates}
        unsaved={unsaved.has(entry.slug) || sharedUnsaved}
        shared={
          sharedUnsaved
            ? { blocked_models: presets.blocked_models, blocked_providers: presets.blocked_providers }
            : undefined
        }
        last={state.data?.slugs[entry.slug]}
        update={update}
        onChange={(patch) =>
          setPresets((old) => ({
            ...old,
            items: old.items.map((i) => (itemSlug(i) === entry.slug ? { ...i, ...patch } : i)),
          }))
        }
        onStop={() => {
          setPresets((old) => ({ ...old, items: old.items.filter((i) => itemSlug(i) !== entry.slug) }));
          setSelected(GLOBAL_KEY);
          notifications.show({ message: `${entry.slug} stops being managed once you save.`, color: 'blue' });
        }}
        saveBar={saveBar}
      />
    );
  } else if (entry.catalog !== null) {
    const preset = entry.catalog;
    pane = (
      <Stack gap="lg">
        <PresetInspector
          entry={entry}
          preset={preset}
          inspect={inspect}
          onAdopt={() => {
            setAdopting(entry.slug);
            adoptModal.open();
          }}
          onManageAgain={
            preset.managed && entry.slug.startsWith('vibonomics-')
              ? () => addItem({ ...PRESET_DEFAULTS, slug: entry.slug })
              : null
          }
        />
        {draft.dirty && saveBar}
      </Stack>
    );
  }

  return (
    <>
      <Flex direction={{ base: 'column', md: 'row' }} gap="lg" align={{ base: 'stretch', md: 'flex-start' }}>
        <PresetsPanel
          entries={entries}
          selected={entry === null ? GLOBAL_KEY : entry.slug}
          onSelect={setSelected}
          catalog={catalogView}
          refreshing={sync.isPending}
          onRefresh={() => sync.mutate()}
          onNew={newModal.open}
          canAdd={presets.items.length < MAX_PRESETS}
          keyMissing={keyMissing}
          listProblem={listProblem}
          unsaved={unsaved}
        />
        <Stack gap="lg" style={{ flex: 1, minWidth: 0 }}>
          {pane}
        </Stack>
      </Flex>

      <NewPresetModal
        opened={newOpen}
        onClose={newModal.close}
        templates={templates}
        taken={new Set(presets.items.map(itemSlug))}
        onAccount={new Set((catalog.data?.presets ?? []).map((p) => p.slug))}
        onCreate={(name, template) => {
          addItem({ ...PRESET_DEFAULTS, slug: presetSlug(name), template_slug: template });
          newModal.close();
        }}
      />
      <AdoptPresetModal
        slug={adopting}
        opened={adoptOpen}
        onClose={adoptModal.close}
        onAdopted={(adopted) => {
          // The adopt call put the item in the cached settings; the draft needs it too, or the next Save would drop it
          // and so hand the preset back.
          const item = { ...PRESET_DEFAULTS, ...adopted };
          draft.absorb((old) => ({ ...old, presets: withItem(old.presets, item) }));
          setSelected(itemSlug(item));
        }}
      />
    </>
  );
}
