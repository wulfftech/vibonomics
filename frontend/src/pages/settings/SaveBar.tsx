import { Button, Card, Group, Text } from '@mantine/core';
import { LeaveGuard } from './LeaveGuard';

/** "1 unsaved change", "3 unsaved changes", or just "Unsaved changes" when nobody counted them. */
function unsavedLabel(changes: number | undefined): string {
  if (changes === undefined || changes < 1) {
    return 'Unsaved changes';
  }
  return `${changes} unsaved ${changes === 1 ? 'change' : 'changes'}`;
}

/**
 * The footer every settings section shares: Discard (when edited) and Save. While there are unsaved changes it sticks
 * to the bottom of the window and says how many, so Save is never a scroll away.
 * `dirty` means the draft differs from what is saved. `canSave` is separate so that a draft that cannot be saved
 * yet (a blank name, say) still offers Discard, and still warns before it is left. `saveLabel` names what Save does
 * when it does more than save, such as writing to OpenRouter. `guardWithin` is a path prefix the user may move around
 * in without losing the draft, for a page whose draft covers several addresses.
 */
export function SaveBar({
  dirty,
  canSave = true,
  saving,
  onSave,
  onReset,
  changes,
  saveLabel = 'Save',
  guardWithin,
}: {
  dirty: boolean;
  canSave?: boolean;
  saving: boolean;
  onSave: () => void;
  onReset: () => void;
  /** How many settings differ from what is saved, when the caller knows. */
  changes?: number;
  saveLabel?: string;
  guardWithin?: string;
}) {
  const save = (
    <Button onClick={onSave} loading={saving} disabled={!dirty || !canSave}>
      {saveLabel}
    </Button>
  );
  return (
    <>
      <LeaveGuard when={dirty} within={guardWithin} />
      {dirty ? (
        <Card
          withBorder
          padding="xs"
          role="region"
          aria-label="Unsaved changes"
          style={{ position: 'sticky', bottom: 8, zIndex: 3 }}
        >
          <Group justify="space-between" gap="xs">
            <Text size="sm" fw={500} pl={4}>
              {unsavedLabel(changes)}
            </Text>
            <Group gap="xs">
              <Button variant="default" onClick={onReset} disabled={saving} aria-label="Discard changes">
                Discard
              </Button>
              {save}
            </Group>
          </Group>
        </Card>
      ) : (
        <Group justify="flex-end">{save}</Group>
      )}
    </>
  );
}
