import { Stack, Title } from '@mantine/core';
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
      <Title order={1} size="h2">
        Presets
      </Title>
      {canChange ? <PresetsManager /> : <PresetsReadOnly />}
    </Stack>
  );
}
