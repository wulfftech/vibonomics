import { Alert, Code, Stack, Text } from '@mantine/core';
import { Disclosure } from './PresetParts';

/** Said wherever a preset's system prompt is shown, so the owner reads the same promise everywhere. */
export const SYSTEM_PROMPT_NOTE =
  'Has a system prompt. It is resent unchanged on every update; the old text is backed up first.';

/**
 * A preset's live system prompt: what Vibonomics does with it, and the text itself behind a toggle. `prompt` is null
 * when OpenRouter gave none, which also happens when it says there is one but sent no text.
 */
export function LiveSystemPrompt({
  present,
  prompt,
  cut = false,
}: {
  present: boolean;
  prompt: string | null | undefined;
  /** `prompt` is only the start of a longer text. */
  cut?: boolean;
}) {
  if (!present) {
    return null;
  }
  return (
    <Alert color="blue" variant="light" py="xs">
      <Stack gap={4}>
        <Text size="sm">{SYSTEM_PROMPT_NOTE}</Text>
        {typeof prompt === 'string' && (
          <Disclosure
            label={`Show the system prompt (${cut ? 'first ' : ''}${prompt.length.toLocaleString('en')} ${prompt.length === 1 ? 'character' : 'characters'})`}
          >
            <Code block aria-label="Live system prompt" tabIndex={0} style={{ maxHeight: 320, overflow: 'auto' }}>
              {prompt}
            </Code>
          </Disclosure>
        )}
      </Stack>
    </Alert>
  );
}
