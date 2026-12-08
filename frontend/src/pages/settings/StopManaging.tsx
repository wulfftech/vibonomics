import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';

/**
 * Takes a preset out of the list Vibonomics keeps up to date. It is a change to the settings like any other, so it
 * waits for Save, and Discard brings the preset back. Nothing happens on OpenRouter.
 */
export function StopManaging({
  slug,
  adopted,
  created,
  onConfirm,
}: {
  slug: string;
  adopted: boolean;
  /** The preset exists on OpenRouter; false for one that was added here and never saved. */
  created: boolean;
  onConfirm: () => void;
}) {
  const [opened, { open, close }] = useDisclosure(false);
  return (
    <>
      <Group justify="flex-start">
        <Button variant="subtle" color="red" size="compact-sm" onClick={open}>
          Stop managing
        </Button>
      </Group>
      <Modal opened={opened} onClose={close} title="Stop managing this preset?" centered>
        <Stack gap="sm">
          <Text size="sm">
            Vibonomics stops updating <code>{slug}</code> when you save.
            {created
              ? ' The preset stays on OpenRouter as it is; nothing is deleted.'
              : ' It was never saved, so nothing is on OpenRouter.'}
          </Text>
          {adopted && (
            <Text size="sm">
              It was adopted, so this hands it back. It isn&apos;t written again unless you re-adopt it.
            </Text>
          )}
        </Stack>
        <Group justify="flex-end" mt="lg">
          <Button variant="default" onClick={close}>
            Keep managing
          </Button>
          <Button
            color="red"
            onClick={() => {
              close();
              onConfirm();
            }}
          >
            Stop managing
          </Button>
        </Group>
      </Modal>
    </>
  );
}
