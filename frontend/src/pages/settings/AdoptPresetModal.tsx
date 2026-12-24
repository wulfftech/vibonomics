import { Alert, Button, Checkbox, Code, Group, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useEffect, useState } from 'react';
import { useAdoptPreset, useInspectPreset } from '../../api/presets';
import { ApiError } from '../../api/client';
import type { PresetSettings } from '../../api/types';
import { ErrorState, LoadingState } from '../../components/DataState';
import { LiveSystemPrompt } from './LiveSystemPrompt';
import { PassthroughBlock } from './PresetParts';

/**
 * Adopting hands a preset made by hand to Vibonomics, so everything it would send back is shown first, as the raw
 * JSON, and has to be ticked as read. What is adopted is exactly what was shown: the answer is held here, and
 * inspecting again (after the preset changed on OpenRouter) clears the tick.
 */
function AdoptBody({
  slug,
  adopt,
  onClose,
  onAdopted,
}: {
  slug: string;
  adopt: ReturnType<typeof useAdoptPreset>;
  onClose: () => void;
  onAdopted: (item: PresetSettings) => void;
}) {
  const inspect = useInspectPreset();
  const [read, setRead] = useState(false);
  const { mutate: inspectPreset } = inspect;
  const { reset: resetAdopt } = adopt;

  useEffect(() => {
    resetAdopt();
    inspectPreset(slug);
  }, [inspectPreset, resetAdopt, slug]);

  const inspectAgain = () => {
    setRead(false);
    adopt.reset();
    inspectPreset(slug);
  };

  if (inspect.isPending || inspect.isIdle) {
    return <LoadingState label="Reading the preset from OpenRouter…" />;
  }
  if (inspect.isError) {
    return (
      <Stack gap="md">
        <ErrorState
          title="Could not read the preset"
          message={`${inspect.error.message} Nothing was adopted. Inspect again to retry.`}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Close
          </Button>
          <Button variant="light" onClick={inspectAgain}>
            Inspect again
          </Button>
        </Group>
      </Stack>
    );
  }

  const seen = inspect.data;
  const blocked = seen.blockers.length > 0 || !seen.adoptable;
  const changed = adopt.error instanceof ApiError && adopt.error.status === 409;
  const confirm = () =>
    adopt.mutate(
      { slug, digest: seen.digest },
      {
        onSuccess: (item) => {
          onAdopted(item);
          onClose();
          notifications.show({
            message: `Adopted ${item.slug}. Writing is off until you turn it on.`,
            color: 'green',
          });
        },
      },
    );

  return (
    <Stack gap="md">
      <Text size="sm">
        Vibonomics would manage these keys of <Code>@preset/{seen.slug}</Code>:{' '}
        {seen.managed_keys.map((key, i) => (
          <span key={key}>
            {i > 0 && ', '}
            <Code>{key}</Code>
          </span>
        ))}
        . Adopting writes nothing; writing starts off.
      </Text>
      <LiveSystemPrompt
        present={seen.has_system_prompt}
        prompt={seen.system_prompt}
        cut={seen.system_prompt_truncated}
      />
      <PassthroughBlock passthrough={seen.passthrough} />
      {seen.blockers.map((reason) => (
        <Alert key={reason} color="red" variant="light" py="xs">
          {reason}
        </Alert>
      ))}
      {blocked && seen.blockers.length === 0 && (
        <Alert color="red" variant="light" py="xs">
          This preset cannot be adopted.
        </Alert>
      )}
      <Checkbox
        label="I have read these keys"
        checked={read}
        disabled={blocked}
        onChange={(event) => setRead(event.currentTarget.checked)}
      />
      {adopt.isError && (
        <Alert color={changed ? 'yellow' : 'red'} variant="light" py="xs">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{adopt.error.message}</Text>
            {changed && (
              <Button size="compact-sm" variant="default" onClick={inspectAgain}>
                Inspect again
              </Button>
            )}
          </Stack>
        </Alert>
      )}
      <Group justify="flex-end">
        <Button variant="default" disabled={adopt.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button loading={adopt.isPending} disabled={blocked || !read} onClick={confirm}>
          Adopt this preset
        </Button>
      </Group>
    </Stack>
  );
}

/**
 * Opens on a preset made by hand. The body mounts, and so inspects the preset anew, each time it opens. It stays open
 * while the adoption runs: closed early, the page would not hear of the adopted preset, and its next save would hand
 * the preset back.
 */
export function AdoptPresetModal({
  slug,
  opened,
  onClose,
  onAdopted,
}: {
  slug: string;
  opened: boolean;
  onClose: () => void;
  onAdopted: (item: PresetSettings) => void;
}) {
  const adopt = useAdoptPreset();
  return (
    <Modal
      opened={opened}
      onClose={() => !adopt.isPending && onClose()}
      closeButtonProps={{ disabled: adopt.isPending }}
      title={`Adopt ${slug}`}
      size="lg"
      centered
    >
      <AdoptBody slug={slug} adopt={adopt} onClose={onClose} onAdopted={onAdopted} />
    </Modal>
  );
}
