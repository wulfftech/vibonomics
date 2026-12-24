import { notifications } from '@mantine/notifications';
import { useRef } from 'react';
import { useApplyPreset, usePresetPlan, useSyncPresets, type SharedBlocklists } from '../../api/presets';
import type { PresetPlan, PresetSettings } from '../../api/types';
import { itemSlug } from '../../lib/presets';

/** The slug a plan request was made for. */
export function plannedSlug(request: { slug: string } | { settings: PresetSettings } | undefined): string | null {
  if (request === undefined) {
    return null;
  }
  return 'slug' in request ? request.slug : itemSlug(request.settings);
}

/** A plan that can be sent: it writes something, and it was made from saved settings. */
export function isWritable(plan: PresetPlan): boolean {
  return ['create', 'update'].includes(plan.action) && Boolean(plan.digest) && !plan.draft;
}

/** What the live check objected to first, for a plan it failed. */
function firstError(plan: PresetPlan): string {
  return plan.validation.find((finding) => finding.level === 'error')?.message ?? 'see the preview for the problem';
}

/**
 * The dry run and the write for whichever preset is open. One plan is kept at a time, and it says whose it is
 * (`plan.slug`), so a page that shows another preset must not show it.
 */
export function usePresetUpdate() {
  const plan = usePresetPlan();
  const apply = useApplyPreset();
  const sync = useSyncPresets();

  // The preset the last plan was asked for. The page keeps one plan, so planning again after a write must not replace
  // the preview of another preset that was asked for in the meantime.
  const asked = useRef<string | null>(null);
  const request = (body: Parameters<typeof plan.mutateAsync>[0]) => {
    asked.current = plannedSlug(body);
    return plan.mutateAsync(body);
  };
  // Shows what is live now rather than the plan that was just sent. A failure is on the page, from the plan itself.
  const planAgain = (slug: string) => {
    if (asked.current === slug) {
      request({ slug }).catch(() => undefined);
    }
  };

  // mutateAsync throughout, not callbacks given to mutate: those are dropped when the page is left or another plan is
  // asked for, and a save that promised to write to OpenRouter would then write nothing and say nothing.
  const send = async (slug: string, digest: string) => {
    try {
      const result = await apply.mutateAsync({ slug, digest });
      notifications.show({
        message: result.message,
        color: result.unsaved.length > 0 ? 'yellow' : result.applied ? 'green' : 'blue',
        autoClose: result.unsaved.length > 0 ? 12000 : 5000,
      });
      // The catalogue is only read from OpenRouter on its timer, so a preset just created would stay "not created
      // yet" for half an hour, and an update would show the old version.
      if (result.applied) {
        sync.mutate();
      }
    } catch (error) {
      // The preview is made again below, so the page shows why and what Apply would send now.
      notifications.show({
        message: `Not written: ${(error as Error).message} Check the new preview and apply again.`,
        color: 'red',
      });
    }
    planAgain(slug);
  };

  /** Plans from what was just saved, and sends that plan when it has something to write. */
  const pushSaved = async (slug: string) => {
    let fresh: PresetPlan;
    try {
      fresh = await request({ slug });
    } catch (error) {
      notifications.show({
        message: `Saved, but not sent to OpenRouter: ${(error as Error).message} Preview and apply it by hand.`,
        color: 'red',
      });
      return;
    }
    if (fresh.draft) {
      return;
    }
    if (!fresh.valid) {
      // The server would refuse this write, so it is not asked to. The plan on screen carries the findings.
      notifications.show({
        message: `Saved. Not sent to OpenRouter: the live check failed: ${firstError(fresh)}`,
        color: 'yellow',
        autoClose: 12000,
      });
      return;
    }
    if (!isWritable(fresh) || !fresh.digest) {
      notifications.show({ message: fresh.reason, color: fresh.action === 'blocked' ? 'yellow' : 'blue' });
      return;
    }
    await send(fresh.slug, fresh.digest);
  };

  return {
    plan,
    apply,
    /**
     * Unsaved edits are previewed as they stand, so they can be tried before they are kept. `shared` holds the global
     * blocklists while those are what is unsaved.
     */
    preview: (item: PresetSettings, unsaved: boolean, shared?: SharedBlocklists) => {
      request(unsaved ? { settings: item, ...shared } : { slug: itemSlug(item) }).catch(() => undefined);
    },
    /** Apply the plan on screen, which `isWritable` has to have allowed. */
    applyPlan: () => {
      const current = plan.data;
      if (current?.digest) {
        void send(current.slug, current.digest);
      }
    },
    /**
     * Saving with writing allowed sends the update right away, so a change reaches OpenRouter without a second
     * step.
     */
    pushSaved: (slug: string) => void pushSaved(slug),
  };
}

export type PresetUpdate = ReturnType<typeof usePresetUpdate>;
