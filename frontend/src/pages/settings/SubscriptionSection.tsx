import { Anchor, Button, Card, Code, Group, Modal, Stack, Switch, Text, Title, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { Check, Copy, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useProviders } from '../../api/providers';
import type { ClaudeSubscriptionOut, ProviderOut } from '../../api/types';
import { useClaudeSubscription, useClearClaudeSnapshot, useRotateClaudeToken } from '../../api/subscription';
import { ErrorState, LoadingState } from '../../components/DataState';
import { SubscriptionDetails } from '../../components/models/SubscriptionDetails';
import { claudeUsage } from '../../lib/claudeUsage';
import { useCopyText } from '../../lib/clipboard';
import { DOCS } from '../../lib/docsLinks';
import { relativeTime } from '../../lib/format';
import { Disclosure } from './PresetParts';

/** What stands in for the ingest token on screen until it is revealed. */
const HIDDEN_TOKEN = '••••••••';

/** The text with every copy of the token hidden; the copy buttons still copy the real thing. */
function maskToken(text: string, token: string): string {
  return token === '' ? text : text.split(token).join(HIDDEN_TOKEN);
}

function CopyCode({ value, label }: { value: string; label: string }) {
  const { copied, failed, copy } = useCopyText(2000);
  return (
    <Group gap="xs" justify="flex-end">
      <Tooltip label={copied ? 'Copied' : failed ? "Couldn't copy" : `Copy ${label}`} withArrow>
        <Button
          variant="light"
          color={failed ? 'red' : undefined}
          size="xs"
          leftSection={copied ? <Check size={14} /> : failed ? <X size={14} /> : <Copy size={14} />}
          onClick={(event) => void copy(value, event.currentTarget.parentElement ?? undefined)}
          aria-label={`Copy ${label}`}
        >
          {copied ? 'Copied' : failed ? 'Failed' : 'Copy'}
        </Button>
      </Tooltip>
    </Group>
  );
}

export function SubscriptionSection() {
  const claude = useClaudeSubscription();
  const providers = useProviders();
  const rotate = useRotateClaudeToken();
  const clear = useClearClaudeSnapshot();

  if (claude.isPending) {
    return <LoadingState />;
  }
  if (claude.data === undefined) {
    return (
      <ErrorState
        subject="the Claude subscription"
        message={`${claude.error?.message ?? 'No answer from the server.'} Retry, or reload the page.`}
        onRetry={() => void claude.refetch()}
        retrying={claude.isFetching}
      />
    );
  }
  return <SubscriptionBody data={claude.data} providers={providers.data ?? []} rotate={rotate} clear={clear} />;
}

function SubscriptionBody({
  data,
  providers,
  rotate,
  clear,
}: {
  data: ClaudeSubscriptionOut;
  providers: ProviderOut[];
  rotate: ReturnType<typeof useRotateClaudeToken>;
  clear: ReturnType<typeof useClearClaudeSnapshot>;
}) {
  const [revealed, setRevealed] = useState(false);
  const [rotateOpen, rotateModal] = useDisclosure(false);
  const usage = claudeUsage(data.snapshot, providers);
  const settingsJson = JSON.stringify({ statusLine: { type: 'command', command: data.statusline_command } }, null, 2);
  const shown = (text: string) => (revealed ? text : maskToken(text, data.ingest_token));

  const rotateNow = () => {
    rotateModal.close();
    rotate.mutate(undefined, {
      onSuccess: () =>
        notifications.show({
          message: 'Ingest token replaced. Update your status line command.',
          color: 'green',
        }),
      onError: (error) =>
        notifications.show({
          message: `Could not replace the ingest token: ${error.message} The old one still works; try again.`,
          color: 'red',
        }),
    });
  };

  return (
    <Stack gap="lg">
      <Modal opened={rotateOpen} onClose={rotateModal.close} title="Rotate the ingest token?" centered>
        <Text size="sm">Status lines with the old token stop sending usage. It cannot be restored.</Text>
        <Group justify="flex-end" mt="lg">
          <Button variant="default" onClick={rotateModal.close}>
            Cancel
          </Button>
          <Button color="red" onClick={rotateNow}>
            Rotate token
          </Button>
        </Group>
      </Modal>
      <Title order={2} size="h3">
        Claude subscription
      </Title>

      <Card withBorder padding="md">
        <Stack gap="md">
          <Group justify="space-between" wrap="nowrap">
            <Title order={3} size="h4">
              Current usage
            </Title>
            {data.snapshot && (
              <Button
                variant="subtle"
                size="xs"
                color="red"
                loading={clear.isPending}
                onClick={() =>
                  clear.mutate(undefined, {
                    onSuccess: () => notifications.show({ message: 'Usage data cleared', color: 'green' }),
                    onError: (error) =>
                      notifications.show({
                        message: `Could not clear the usage data: ${error.message} Try again.`,
                        color: 'red',
                      }),
                  })
                }
              >
                Clear received usage
              </Button>
            )}
          </Group>
          {usage ? (
            <>
              <SubscriptionDetails usage={usage} />
              <Text size="xs" c="dimmed">
                {usage.source === 'claude-code' ? 'From Claude Code' : 'From the Anthropic login token'}
                {usage.updatedAt ? ` · updated ${relativeTime(usage.updatedAt)}` : ''}
              </Text>
            </>
          ) : (
            <Text size="sm" c="dimmed">
              Nothing received yet. Usage appears after your next Claude Code turn once the status line is set up.
            </Text>
          )}
        </Stack>
      </Card>

      <Card withBorder padding="md">
        <Stack gap="md">
          <Title order={3} size="h4">
            Live updates from Claude Code
          </Title>
          <Disclosure label="Set up" defaultOpen={data.snapshot === null}>
            <Stack gap="md" pt="xs">
              <Text size="sm" c="dimmed" maw="65ch">
                Add this to your Claude Code user settings. It replaces any existing status line.
              </Text>
              <Text size="sm" fw={500}>
                1. Find your settings file
              </Text>
              <Code block>
                {`Windows  C:\\Users\\<you>\\.claude\\settings.json\nmacOS    /Users/<you>/.claude/settings.json\nLinux    /home/<you>/.claude/settings.json`}
              </Code>

              <Switch
                size="sm"
                label="Show the ingest token in the snippets"
                description="Hidden for screenshots; Copy copies the real token."
                checked={revealed}
                onChange={(event) => setRevealed(event.currentTarget.checked)}
              />

              <Text size="sm" fw={500}>
                2. Add the status line to it
              </Text>
              <Text size="sm" c="dimmed">
                Merge the key into the existing top-level <Code>{'{ … }'}</Code>; keep the settings already there.
              </Text>
              <Code block style={{ whiteSpace: 'pre-wrap' }}>
                {shown(settingsJson)}
              </Code>
              <CopyCode value={settingsJson} label="the settings snippet" />

              <Text size="sm" fw={500}>
                3. Or set the command directly
              </Text>
              <Text size="sm" c="dimmed">
                The <Code>command</Code> value on its own:
              </Text>
              <Code block style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                {shown(data.statusline_command)}
              </Code>
              <CopyCode value={data.statusline_command} label="the status line command" />

              <Text size="xs" c="dimmed">
                The command holds an ingest token: treat it as a secret, and rotate it below if it leaks.{' '}
                <Anchor href={DOCS.claudeStatusLine} target="_blank" rel="noreferrer" size="xs">
                  Setup notes
                </Anchor>
              </Text>
            </Stack>
          </Disclosure>
          <Group gap="xs">
            <Button variant="default" loading={rotate.isPending} onClick={rotateModal.open}>
              Rotate ingest token
            </Button>
            <Anchor href={data.docs_url} target="_blank" rel="noreferrer" size="sm">
              Claude Code status line documentation
            </Anchor>
          </Group>
        </Stack>
      </Card>

      <Card withBorder padding="md">
        <Stack gap="sm">
          <Title order={3} size="h4">
            Usage credits (overage)
          </Title>
          <Text size="sm" maw="65ch">
            To show monthly credit spend, add a Claude Code login token (<Code>user:profile</Code> scope) to the{' '}
            <Anchor component={Link} to="/settings/providers?edit=anthropic" size="sm">
              Anthropic provider
            </Anchor>
            .
          </Text>
          <Text size="xs" c="dimmed">
            <Code>claude setup-token</Code> tokens lack that scope and will not work.
          </Text>
        </Stack>
      </Card>
    </Stack>
  );
}
