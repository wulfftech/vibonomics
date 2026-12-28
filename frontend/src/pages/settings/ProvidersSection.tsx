import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Code,
  Group,
  Modal,
  Radio,
  ScrollArea,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { CircleAlert, ExternalLink, Lock, Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useEventStream } from '../../api/eventStream';
import {
  providerFor,
  useCreateProvider,
  useDeleteProvider,
  useProviders,
  useProviderTypes,
  useRefreshProvider,
  useTestProvider,
  useTestProviderDraft,
  useUpdateProvider,
} from '../../api/providers';
import type { ProviderOut, ProviderTypeOut } from '../../api/types';
import { EmptyState, ErrorState, LoadingState } from '../../components/DataState';
import { ProviderDot } from '../../components/ProviderDot';
import { TipTarget } from '../../components/TipTarget';
import { tone } from '../../lib/tone';
import { SecretInput } from '../../components/SecretInput';
import { DASH, relativeTime } from '../../lib/format';
import { statusColor, statusLabel } from '../../lib/status';

const BALANCE_LABELS: Record<string, { label: string; color: string }> = {
  key: { label: 'key', color: 'green' },
  management: { label: 'management key', color: 'blue' },
  admin: { label: 'admin key', color: 'blue' },
  none: { label: 'none', color: 'gray' },
};

function BalanceSupportBadge({ support, note }: { support: string; note: string }) {
  const entry = BALANCE_LABELS[support] ?? { label: support, color: 'gray' };
  return (
    <Tooltip label={note || 'No balance API'} multiline maw={300} withArrow>
      <TipTarget>
        <Badge size="md" variant="light" color={entry.color}>
          {entry.label}
        </Badge>
      </TipTarget>
    </Tooltip>
  );
}

function KeyBadge({ provider, envVar }: { provider: ProviderOut; envVar: string | undefined }) {
  if (provider.api_key_locked) {
    return (
      <Tooltip label={`Set by the environment variable ${envVar ?? ''}`.trim()} withArrow>
        <TipTarget>
          <Badge size="md" variant="light" color="green" leftSection={<Lock size={12} />}>
            Set by env
          </Badge>
        </TipTarget>
      </Tooltip>
    );
  }
  if (provider.api_key_set) {
    return (
      <Badge size="md" variant="light" color="green">
        Key {provider.api_key_hint ?? ''}
      </Badge>
    );
  }
  return (
    <Badge size="md" variant="light" color="gray">
      No key
    </Badge>
  );
}

const QUEUED_MESSAGE = 'Queued; runs after the current refresh.';

function optionString(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** The scheme and host a base URL names, as the server compares them; the text itself while it is not a URL yet. */
function originOf(url: string | null | undefined, fallback: string): string {
  const text = (url ?? '').trim() || fallback;
  try {
    return new URL(text).origin;
  } catch {
    return text;
  }
}

/** The add/edit form for one provider. Secrets are never shown; empty means "keep". */
function ProviderForm({
  provider,
  type,
  onClose,
}: {
  provider: ProviderOut | null;
  type: ProviderTypeOut;
  onClose: () => void;
}) {
  const create = useCreateProvider();
  const update = useUpdateProvider();
  const test = useTestProvider();
  const testDraft = useTestProviderDraft();
  const refresh = useRefreshProvider();
  const { markRequested } = useEventStream();

  const [name, setName] = useState(provider?.name ?? type.name);
  // Enabled is switched in the table row, where it saves at once; a new provider starts enabled.
  const enabled = provider?.enabled ?? true;
  const [baseUrl, setBaseUrl] = useState(provider?.base_url ?? '');
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [mgmtKey, setMgmtKey] = useState<string | null>(null);
  const [extraKey, setExtraKey] = useState<string | null>(null);
  const [options, setOptions] = useState<Record<string, string>>(() =>
    Object.fromEntries(type.options.map((o) => [o.key, optionString(provider?.options[o.key])])),
  );
  const [tested, setTested] = useState<{ ok: boolean; message: string } | null>(null);

  const save = provider === null ? create : update;
  const baseUrlMissing = type.custom && baseUrl.trim() === '';
  const moved =
    provider !== null &&
    originOf(baseUrl, type.default_base_url) !== originOf(provider.base_url, type.default_base_url);
  // An environment key stays with the address it was set for, so a new address takes a typed key.
  const locked = {
    api: provider?.api_key_locked === true && !moved,
    mgmt: provider?.mgmt_key_locked === true && !moved,
    extra: provider?.extra_key_locked === true && !moved,
  };
  const dropsKeys =
    moved && provider !== null && (provider.api_key_set || provider.mgmt_key_set || provider.extra_key_set);
  const optionMissing = type.options.some((o) => o.required && (options[o.key] ?? '').trim() === '');

  const optionPayload = () =>
    Object.fromEntries(
      Object.entries(options)
        .map(([key, value]) => [key, value.trim()] as const)
        .filter(([, value]) => value !== ''),
    );

  const afterSave = (saved: ProviderOut) => {
    markRequested(['models', 'balances']);
    // mutateAsync, not mutate: onClose unmounts this form, and a per-call callback never fires after that.
    void refresh.mutateAsync([saved.id]).then(
      (answer) => {
        if (answer.status === 'queued') {
          notifications.show({ message: QUEUED_MESSAGE, color: 'blue' });
        }
      },
      // The save went through; the next scheduled refresh picks the provider up.
      () => undefined,
    );
    notifications.show({ message: 'Saved. Refreshing…', color: 'green' });
    onClose();
  };

  const submit = () => {
    if (provider === null) {
      create.mutate(
        {
          type: type.type,
          name: name.trim() || null,
          enabled,
          base_url: baseUrl.trim() || null,
          options: optionPayload(),
          api_key: apiKey,
          mgmt_key: mgmtKey,
          extra_key: extraKey,
        },
        { onSuccess: afterSave },
      );
    } else {
      update.mutate(
        {
          id: provider.id,
          body: {
            name: name.trim() || null,
            base_url: baseUrl.trim(),
            options: optionPayload(),
            api_key: locked.api ? null : apiKey,
            mgmt_key: locked.mgmt ? null : mgmtKey,
            extra_key: locked.extra ? null : extraKey,
          },
        },
        { onSuccess: afterSave },
      );
    }
  };

  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">
        {type.description}
      </Text>
      <TextInput label="Name" value={name} onChange={(event) => setName(event.currentTarget.value)} />
      <TextInput
        label="Base URL"
        required={type.custom}
        description={
          dropsKeys
            ? 'Another host: saving clears the stored keys.'
            : type.custom
              ? 'The OpenAI-compatible endpoint, ending in /v1 or equivalent.'
              : 'Optional override; leave empty for the default.'
        }
        placeholder={type.custom ? 'https://example.com/v1' : type.default_base_url}
        value={baseUrl}
        error={baseUrlMissing && save.isError ? 'Required for custom providers' : undefined}
        onChange={(event) => setBaseUrl(event.currentTarget.value)}
      />
      <SecretInput
        label="API key"
        description={
          <>
            {type.keys_url && (
              <>
                <Anchor href={type.keys_url} target="_blank" rel="noreferrer" size="xs">
                  Get a key
                </Anchor>
                .{' '}
              </>
            )}
            Or set <Code>{type.env_key}</Code>
            {type.env_key_url && (
              <>
                {' '}
                and its address in <Code>{type.env_key_url}</Code>
              </>
            )}
            .{type.models_require_key ? ' Models are only listed with a key.' : ''}
          </>
        }
        stored={(provider?.api_key_set ?? false) && locked.api === (provider?.api_key_locked ?? false)}
        locked={locked.api}
        envVar={type.env_key}
        value={apiKey}
        onChange={setApiKey}
      />
      {type.mgmt_key_label && (
        <SecretInput
          label={type.mgmt_key_label}
          description={
            <>
              {type.mgmt_key_help ?? ''} Or set <Code>{type.env_mgmt_key}</Code>.
            </>
          }
          stored={(provider?.mgmt_key_set ?? false) && locked.mgmt === (provider?.mgmt_key_locked ?? false)}
          locked={locked.mgmt}
          envVar={type.env_mgmt_key}
          value={mgmtKey}
          onChange={setMgmtKey}
        />
      )}
      {type.extra_key_label && (
        <SecretInput
          label={type.extra_key_label}
          description={
            <>
              {type.extra_key_help ? `${type.extra_key_help} ` : ''}
              {type.extra_key_env ? (
                <>
                  Or set <Code>{type.extra_key_env}</Code>.
                </>
              ) : null}
            </>
          }
          stored={(provider?.extra_key_set ?? false) && locked.extra === (provider?.extra_key_locked ?? false)}
          locked={locked.extra}
          envVar={type.extra_key_env ?? undefined}
          value={extraKey}
          onChange={setExtraKey}
        />
      )}
      {type.options.map((option) => (
        <TextInput
          key={option.key}
          label={option.label}
          description={option.description || undefined}
          placeholder={option.placeholder || undefined}
          required={option.required}
          value={options[option.key] ?? ''}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setOptions((old) => ({ ...old, [option.key]: value }));
          }}
        />
      ))}
      {type.balance_note && (
        <Text size="xs" c="dimmed">
          Balance: {type.balance_note}
        </Text>
      )}
      {save.error && (
        <Alert color="red" icon={<CircleAlert size={16} />} title="Not saved">
          {save.error.message} Check the fields above and save again; nothing was changed.
        </Alert>
      )}
      {tested && (
        <Text size="sm" style={{ color: tested.ok ? tone('green') : tone('red') }}>
          {tested.message}
        </Text>
      )}
      <Group justify="flex-end">
        <Button variant="default" onClick={onClose}>
          Cancel
        </Button>
        <Tooltip label="Tests what is in this form; nothing is saved" withArrow>
          <Button
            variant="default"
            loading={test.isPending || testDraft.isPending}
            disabled={baseUrlMissing || optionMissing}
            onClick={() => {
              setTested(null);
              const done = {
                onSuccess: setTested,
                onError: (error: Error) => setTested({ ok: false, message: error.message }),
              };
              if (provider === null) {
                testDraft.mutate(
                  {
                    type: type.type,
                    name: name.trim() || null,
                    enabled,
                    base_url: baseUrl.trim() || null,
                    options: optionPayload(),
                    api_key: apiKey,
                    mgmt_key: mgmtKey,
                    extra_key: extraKey,
                  },
                  done,
                );
              } else {
                test.mutate(
                  {
                    id: provider.id,
                    body: {
                      api_key: locked.api ? undefined : (apiKey ?? undefined),
                      mgmt_key: locked.mgmt ? undefined : (mgmtKey ?? undefined),
                      extra_key: locked.extra ? undefined : (extraKey ?? undefined),
                      // '' is sent as it is: Save resets the override on '', so Test must too.
                      base_url: baseUrl.trim(),
                      options: optionPayload(),
                    },
                  },
                  done,
                );
              }
            }}
          >
            Test
          </Button>
        </Tooltip>
        <Button loading={save.isPending} disabled={baseUrlMissing || optionMissing} onClick={submit}>
          Save
        </Button>
      </Group>
    </Stack>
  );
}

/** The line under a provider's name: its type when the name doesn't already say it, and a Base URL override. */
function subline(provider: ProviderOut, type: ProviderTypeOut | undefined): string {
  const typeName = type?.name ?? provider.type;
  const parts = [
    typeName.trim().toLowerCase() === provider.name.trim().toLowerCase() ? null : typeName,
    provider.base_url,
  ];
  return parts.filter((part) => part !== null && part !== '').join(' · ');
}

type FormTarget = { provider: ProviderOut | null; type: string };

/** The form `?edit=` asks for: the row with that id or of that type, else the Add form for that type, else none. */
function linkedForm(
  edit: string | null,
  rows: ProviderOut[] | undefined,
  types: ProviderTypeOut[] | undefined,
): FormTarget | null {
  if (edit === null || rows === undefined || types === undefined) {
    return null;
  }
  const row = providerFor(rows, edit);
  if (row !== undefined) {
    return { provider: row, type: row.type };
  }
  return types.some((t) => t.type === edit) ? { provider: null, type: edit } : null;
}

/**
 * One table row. It owns its mutations: a mutation shared by every row reports only its latest call, so a
 * second click elsewhere would swallow the first row's result.
 */
function ProviderRow({
  provider,
  type,
  onEdit,
  onDelete,
}: {
  provider: ProviderOut;
  type: ProviderTypeOut | undefined;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const update = useUpdateProvider();
  const test = useTestProvider();
  return (
    <Table.Tr>
      <Table.Td>
        <Group gap={6} wrap="nowrap">
          <ProviderDot type={provider.type} />
          <Text size="sm" fw={500}>
            {provider.name}
          </Text>
        </Group>
        {subline(provider, type) !== '' && (
          <Text size="xs" c="dimmed">
            {subline(provider, type)}
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <Switch
          aria-label={`Enable ${provider.name}`}
          checked={provider.enabled}
          disabled={update.isPending}
          onChange={(event) => {
            const on = event.currentTarget.checked;
            update.mutate(
              { id: provider.id, body: { enabled: on } },
              {
                onSuccess: () =>
                  notifications.show({
                    message: `${provider.name} ${on ? 'enabled' : 'disabled'}.`,
                    color: 'green',
                  }),
                onError: (error) =>
                  notifications.show({
                    message: `Could not ${on ? 'enable' : 'disable'} ${provider.name}: ${error.message}`,
                    color: 'red',
                  }),
              },
            );
          }}
        />
      </Table.Td>
      <Table.Td>
        <KeyBadge provider={provider} envVar={type?.env_key} />
      </Table.Td>
      <Table.Td>{provider.model_count.toLocaleString()}</Table.Td>
      <Table.Td>
        {provider.last_refresh_status ? (
          <Tooltip
            label={`${provider.last_refresh_message ?? statusLabel(provider.last_refresh_status)} · ${relativeTime(provider.last_refresh_at)}`}
            multiline
            maw={360}
            withArrow
          >
            <TipTarget>
              <Badge size="md" variant="light" color={statusColor(provider.last_refresh_status)}>
                {statusLabel(provider.last_refresh_status)}
              </Badge>
            </TipTarget>
          </Tooltip>
        ) : (
          <Text size="sm" c="dimmed">
            {DASH}
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <Group gap={4} wrap="nowrap">
          <BalanceSupportBadge support={provider.balance_support} note={provider.balance_note} />
          {provider.billing_url && (
            <Anchor
              href={provider.billing_url}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open the ${provider.name} billing page`}
            >
              <ExternalLink size={12} />
            </Anchor>
          )}
        </Group>
      </Table.Td>
      <Table.Td>
        {/* Quiet buttons: on every row, filled ones (four red Deletes) outshouted the table they act on. */}
        <Group gap={4} justify="flex-end" wrap="nowrap">
          <Button
            variant="subtle"
            color="gray"
            size="xs"
            loading={test.isPending}
            onClick={() =>
              test.mutate(
                { id: provider.id },
                {
                  onSuccess: (result) =>
                    notifications.show({ message: result.message, color: result.ok ? 'green' : 'red' }),
                  onError: (error) =>
                    notifications.show({
                      message: `Could not test ${provider.name}: ${error.message} Try again.`,
                      color: 'red',
                    }),
                },
              )
            }
          >
            Test
          </Button>
          <Button variant="subtle" size="xs" disabled={type === undefined} onClick={onEdit}>
            Edit
          </Button>
          <Button variant="subtle" color="red" size="xs" onClick={onDelete}>
            Delete
          </Button>
        </Group>
      </Table.Td>
    </Table.Tr>
  );
}

export function ProvidersSection() {
  const mobile = useMediaQuery('(max-width: 48em)');
  const providers = useProviders();
  const types = useProviderTypes();
  const remove = useDeleteProvider();
  const [params, setParams] = useSearchParams();
  const edit = params.get('edit');

  const [picking, setPicking] = useState(false);
  const [pickedType, setPickedType] = useState<string | null>(null);
  const [form, setForm] = useState<FormTarget | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ProviderOut | null>(null);

  const typeList = types.data ?? [];
  const typeOf = (type: string) => typeList.find((t) => t.type === type);
  const rows = providers.data ?? [];

  // `?edit=openrouter` (a type) or `?edit=7` (an id) opens that provider's form, or the Add form for a type that has no
  // row yet. Other pages link here to say "add the key". The address holds it until the form is closed.
  const linked = linkedForm(edit, providers.data, types.data);
  const shown = form ?? linked;
  const shownType = shown ? typeOf(shown.type) : undefined;
  const closeForm = () => {
    setForm(null);
    if (edit !== null) {
      setParams(
        (old) => {
          const next = new URLSearchParams(old);
          next.delete('edit');
          return next;
        },
        { replace: true },
      );
    }
  };

  return (
    <Stack gap="lg">
      <Title order={2} size="h3">
        Providers
      </Title>

      <Group justify="flex-end">
        <Button
          variant="light"
          leftSection={<Plus size={16} />}
          onClick={() => {
            setPickedType(null);
            setPicking(true);
          }}
        >
          Add provider
        </Button>
      </Group>

      {providers.isPending && <LoadingState />}
      {providers.isError && (
        <ErrorState
          subject="the providers"
          message={`${providers.error.message} Retry, or reload the page.`}
          onRetry={() => void providers.refetch()}
          retrying={providers.isFetching}
        />
      )}
      {providers.data && rows.length === 0 && <EmptyState message="No providers yet." />}

      {rows.length > 0 && (
        <Card withBorder padding="md">
          <Table.ScrollContainer minWidth={940}>
            <Table verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Name</Table.Th>
                  <Table.Th w={80}>Enabled</Table.Th>
                  <Table.Th w={140}>Key</Table.Th>
                  <Table.Th w={80}>Models</Table.Th>
                  <Table.Th w={140}>Last refresh</Table.Th>
                  <Table.Th w={180}>Balance API</Table.Th>
                  <Table.Th w={210} />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((provider) => (
                  <ProviderRow
                    key={provider.id}
                    provider={provider}
                    type={typeOf(provider.type)}
                    onEdit={() => setForm({ provider, type: provider.type })}
                    onDelete={() => {
                      remove.reset();
                      setPendingDelete(provider);
                    }}
                  />
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Card>
      )}

      <Modal opened={picking} onClose={() => setPicking(false)} title="Add a provider" size="lg" fullScreen={mobile}>
        <Stack gap="md">
          {types.isPending && <LoadingState />}
          {types.isError && (
            <ErrorState
              subject="the provider types"
              message={`${types.error.message} Retry, or reload the page.`}
              onRetry={() => void types.refetch()}
              retrying={types.isFetching}
            />
          )}
          <ScrollArea.Autosize mah="60vh" offsetScrollbars>
            <Radio.Group value={pickedType ?? ''} onChange={setPickedType} aria-label="Provider type">
              <Stack gap="sm">
                {typeList.map((type) => (
                  <Radio
                    key={type.type}
                    value={type.type}
                    label={
                      <Group gap={6}>
                        <Text size="sm" fw={500}>
                          {type.name}
                        </Text>
                        <BalanceSupportBadge support={type.balance} note={type.balance_note} />
                      </Group>
                    }
                    description={type.description}
                  />
                ))}
              </Stack>
            </Radio.Group>
          </ScrollArea.Autosize>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setPicking(false)}>
              Cancel
            </Button>
            <Button
              disabled={pickedType === null}
              onClick={() => {
                if (pickedType !== null) {
                  setPicking(false);
                  setForm({ provider: null, type: pickedType });
                }
              }}
            >
              Continue
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={shown !== null && shownType !== undefined}
        onClose={closeForm}
        title={shown?.provider ? `Edit ${shown.provider.name}` : `Add ${shownType?.name ?? 'provider'}`}
        size="lg"
        fullScreen={mobile}
      >
        {shown !== null && shownType !== undefined && (
          <ProviderForm
            key={shown.provider?.id ?? shown.type}
            provider={shown.provider}
            type={shownType}
            onClose={closeForm}
          />
        )}
      </Modal>

      <Modal opened={pendingDelete !== null} onClose={() => setPendingDelete(null)} title="Delete provider">
        <Stack gap="md">
          <Text size="sm">
            Delete {pendingDelete?.name ?? 'this provider'}? Its models, prices and keys go; test results stay.
          </Text>
          {pendingDelete?.type === 'openrouter' && (
            <Text size="sm">Its spend history is deleted too; only the last 30 days can be fetched again.</Text>
          )}
          {remove.error && (
            <Text size="sm" style={{ color: tone('red') }}>
              Not deleted: {remove.error.message} Try again, or close this and reload the page.
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button
              color="red"
              loading={remove.isPending}
              onClick={() => {
                if (pendingDelete !== null) {
                  remove.mutate(pendingDelete.id, {
                    onSuccess: () => {
                      notifications.show({ message: 'Provider deleted', color: 'green' });
                      setPendingDelete(null);
                    },
                  });
                }
              }}
            >
              Delete
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
