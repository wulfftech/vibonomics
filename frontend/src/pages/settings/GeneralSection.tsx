import {
  Badge,
  Card,
  Code,
  Group,
  NumberInput,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import type { ReactNode } from 'react';
import { useSystemStatus } from '../../api/system';
import { ErrorState, LoadingState } from '../../components/DataState';
import { DASH } from '../../lib/format';
import { SaveBar } from './SaveBar';
import { toNumber, useSettingsDraft } from './useSettingsDraft';

/** One line of the About card: a label column of fixed width, then the value and its notes, left-aligned. */
function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Group wrap="nowrap" align="flex-start" gap="md">
      <Text size="sm" c="dimmed" w={150} style={{ flexShrink: 0 }}>
        {label}
      </Text>
      <Stack gap={4} align="flex-start" style={{ minWidth: 0 }}>
        {children}
      </Stack>
    </Group>
  );
}

export function GeneralSection() {
  const { query, value, update, dirty, changes, submit, saving, reset } = useSettingsDraft(['general', 'highlight'], {
    general: ['instance_name', 'hide_inactive_models'],
  });
  const system = useSystemStatus();

  if (query.isPending) {
    return <LoadingState />;
  }
  if (query.isError || value === null || query.data === undefined) {
    return (
      <ErrorState
        subject="the settings"
        message={`${query.error?.message ?? 'No answer from the server.'} Retry, or reload the page.`}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const { highlight } = value;
  const setHighlight = (patch: Partial<typeof highlight>) =>
    update((old) => ({ ...old, highlight: { ...old.highlight, ...patch } }));
  const passwordOn = query.data.auth_enabled;

  return (
    <Stack gap="lg">
      <Stack gap={4}>
        <Title order={2} size="h3">
          General
        </Title>
        <Text size="sm" c="dimmed">
          This instance&apos;s name, what the Models page highlights, and how the instance is secured.
        </Text>
      </Stack>

      <Card withBorder padding="md">
        <Stack gap="md">
          <TextInput
            label="Instance name"
            description="Shown in the header and the browser tab"
            maw={360}
            value={value.general.instance_name}
            onChange={(event) => {
              const name = event.currentTarget.value;
              update((old) => ({ ...old, general: { ...old.general, instance_name: name } }));
            }}
          />
        </Stack>
      </Card>

      <Card withBorder padding="md">
        <Stack gap="md">
          <Title order={3} size="h4">
            Display
          </Title>
          {/* Inputs line up along the bottom of the row however far their descriptions wrap. */}
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md" maw={720} style={{ alignItems: 'end' }}>
            <NumberInput
              label="New models"
              description="Days a model shows the New badge after it first appears or is released"
              min={0}
              max={365}
              suffix=" days"
              value={highlight.new_model_days}
              onChange={(next) => setHighlight({ new_model_days: Math.round(toNumber(next)) })}
            />
            <NumberInput
              label="New discounts and price cuts"
              description="Days a fresh discount or price cut stays highlighted"
              min={0}
              max={365}
              suffix=" days"
              value={highlight.new_discount_days}
              onChange={(next) => setHighlight({ new_discount_days: Math.round(toNumber(next)) })}
            />
          </SimpleGrid>
          <Switch
            label="Hide inactive models"
            description="Models a provider no longer lists are hidden from the Models page"
            checked={value.general.hide_inactive_models}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              update((old) => ({ ...old, general: { ...old.general, hide_inactive_models: checked } }));
            }}
          />
        </Stack>
      </Card>

      <Card withBorder padding="md">
        <Stack gap="sm" maw={640}>
          <Title order={3} size="h4">
            About
          </Title>
          <InfoRow label="Version">
            <Text size="sm">{system.data?.version ?? DASH}</Text>
          </InfoRow>
          <InfoRow label="URL base">
            <Text size="sm">{system.data?.url_base ? <Code>{system.data.url_base}</Code> : '/'}</Text>
          </InfoRow>
          <InfoRow label="Password protection">
            <Badge variant="light" color={passwordOn ? 'green' : 'orange'}>
              {passwordOn ? 'On' : 'Off'}
            </Badge>
            {!passwordOn && (
              <Text size="sm" fw={500}>
                Anyone who can reach this instance can change settings and use your keys.
              </Text>
            )}
            <Text size="xs" c="dimmed">
              {passwordOn ? 'Set by ' : 'Set '}
              <Code>VIBONOMICS_PASSWORD</Code>
              {passwordOn
                ? '.'
                : " and restart to require a password, or put your reverse proxy's login in front of it."}
            </Text>
          </InfoRow>
          <InfoRow label="Encryption key">
            <Text size="sm">{query.data.secret_key_from_env ? 'From the environment' : 'Generated key file'}</Text>
            <Text size="xs" c="dimmed">
              {query.data.secret_key_from_env ? (
                <>
                  Read from <Code>VIBONOMICS_SECRET_KEY</Code>.
                </>
              ) : (
                <>
                  Stored as <Code>secret.key</Code> in the config directory; back it up with the database, or set{' '}
                  <Code>VIBONOMICS_SECRET_KEY</Code>.
                </>
              )}
            </Text>
          </InfoRow>
        </Stack>
      </Card>

      <SaveBar
        dirty={dirty}
        changes={changes}
        canSave={value.general.instance_name.trim() !== ''}
        saving={saving}
        onReset={reset}
        onSave={() => submit()}
      />
    </Stack>
  );
}
