import { Code, Stack, Text, Title } from '@mantine/core';
import { useCanChange } from '../api/system';
import { PresetsReadOnly } from './presets/PresetsReadOnly';
import { PresetsManager } from './settings/PresetsManager';

/**
 * OpenRouter presets that Vibonomics keeps pointed at the best value. The operator gets the whole editor; a visitor to
 * an instance that is open to read gets each preset's address and what it points at now, and nothing that is the
 * owner's alone (the configs on the account). Routed at `/presets` and `/presets/:slug`.
 */
export function PresetsPage() {
  const canChange = useCanChange();
  return (
    <Stack gap="lg">
      <Stack gap={4}>
        <Title order={1} size="h2">
          Presets
        </Title>
        <Text size="sm" c="dimmed" maw="65ch">
          OpenRouter presets that follow the best score per dollar. Any client can use <Code>@preset/name</Code> as its
          model and get the day&apos;s best value without pinning a provider.
        </Text>
        {canChange && (
          <Text size="sm" c="dimmed" maw="65ch">
            Each update is a new version of the preset. Vibonomics only writes a preset it created itself or that you
            adopted, and never deletes one.
          </Text>
        )}
      </Stack>
      {canChange ? <PresetsManager /> : <PresetsReadOnly />}
    </Stack>
  );
}
