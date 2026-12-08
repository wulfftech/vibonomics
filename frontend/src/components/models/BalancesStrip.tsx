import { Anchor, Badge, Box, Card, Collapse, Group, Stack, Text, UnstyledButton } from '@mantine/core';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useClaudeSubscription } from '../../api/subscription';
import type { ProviderOut } from '../../api/types';
import { claudeUsage } from '../../lib/claudeUsage';
import { providerTextColor } from '../../lib/providerColors';
import { ProviderDot } from '../ProviderDot';
import { AnthropicCard } from './AnthropicCard';
import { BalanceFooter, BalanceBody } from './BalanceBody';
import { OpenCodeCard } from './OpenCodeCard';
import { Tip } from './Tip';
import { DASH, money } from '../../lib/format';

/** A provider that stands alone on the strip: one vendor, one card. */
function ProviderCard({ provider }: { provider: ProviderOut }) {
  return (
    <Card withBorder padding="sm">
      <Stack gap={4}>
        <Group justify="space-between" wrap="nowrap" gap="xs">
          <Group gap={6} wrap="nowrap" miw={0}>
            <ProviderDot type={provider.type} />
            <Text size="sm" fw={500} truncate="end" style={{ color: providerTextColor(provider.type) }}>
              {provider.name}
            </Text>
          </Group>
          {provider.last_refresh_status === 'error' && (
            <Tip label={provider.last_refresh_message ?? 'The last model refresh failed'} maw={320}>
              <Badge color="red" variant="light" size="xs">
                Refresh failed
              </Badge>
            </Tip>
          )}
        </Group>
        <BalanceBody provider={provider} />
        <BalanceFooter providers={[provider]} />
      </Stack>
    </Card>
  );
}

/**
 * One compact card per vendor with what its APIs say about credit, spend and plan usage.
 *
 * Anthropic and OpenCode each get a single card even when they arrive as two provider rows, because
 * the operator thinks of them as one account: Anthropic's Admin API spend belongs beside the Claude
 * subscription's plan windows, and Console credit belongs beside the Go plan's windows.
 */
export function BalancesStrip({ providers }: { providers: ProviderOut[] }) {
  const enabled = providers.filter((provider) => provider.enabled);
  const phone = useMediaQuery('(max-width: 48em)') ?? false;
  const [open, { toggle }] = useDisclosure(false);
  const gridId = useId();
  const claude = useClaudeSubscription();
  const usage = claudeUsage(claude.data?.snapshot ?? null, enabled);
  if (enabled.length === 0 && usage === null) {
    return (
      <Text size="sm" c="dimmed">
        No providers are enabled.{' '}
        <Anchor component={Link} to="/settings/providers" size="sm">
          Add one in Settings
        </Anchor>
      </Text>
    );
  }

  const cards: ReactNode[] = [];
  const merged = new Set<string>();
  // The first Console row and the first Go row make the one OpenCode card; any further row stands alone, like a
  // second Anthropic row, so its balance and its refresh error still show.
  const consoleProvider = enabled.find((entry) => entry.type === 'opencode') ?? null;
  const goProvider = enabled.find((entry) => entry.type === 'opencode-go') ?? null;
  if (usage !== null && !enabled.some((provider) => provider.type === 'anthropic')) {
    cards.push(<AnthropicCard key="claude" provider={null} usage={usage} />);
  }
  for (const provider of enabled) {
    if (provider.type === 'anthropic' && !merged.has('anthropic')) {
      merged.add('anthropic');
      cards.push(<AnthropicCard key="anthropic" provider={provider} usage={usage} />);
      continue;
    }
    if (provider === consoleProvider || provider === goProvider) {
      // The two rows belong to the one card; the second must not fall through as its own.
      if (!merged.has('opencode')) {
        merged.add('opencode');
        cards.push(<OpenCodeCard key="opencode" consoleProvider={consoleProvider} goProvider={goProvider} />);
      }
      continue;
    }
    cards.push(<ProviderCard key={provider.id} provider={provider} />);
  }
  // auto-fill with a rem minimum: a card keeps 16rem of room at any text size, and the row wraps instead.
  const grid = (
    <Box
      id={gridId}
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(min(16rem, 100%), 1fr))',
        gap: 'var(--mantine-spacing-sm)',
      }}
    >
      {cards}
    </Box>
  );
  if (!phone) {
    return grid;
  }
  // On a phone the cards would push the table a screen down, so they fold into one line until asked for.
  const summary = enabled.map((provider) => `${provider.name} ${balanceSummary(provider)}`).join(' · ');
  return (
    <Stack gap="xs">
      <UnstyledButton
        onClick={toggle}
        aria-expanded={open}
        aria-controls={gridId}
        className="mantine-focus-auto"
        style={{ borderRadius: 'var(--mantine-radius-sm)' }}
      >
        <Group gap={6} wrap="nowrap">
          {open ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
          <Text size="sm" fw={500} style={{ flex: 'none' }}>
            Balances
          </Text>
          <Text size="xs" c="dimmed" truncate="end" miw={0}>
            {summary || (usage !== null ? 'Claude subscription' : '')}
          </Text>
        </Group>
      </UnstyledButton>
      <Collapse expanded={open}>{grid}</Collapse>
    </Stack>
  );
}

/** A provider's balance in a few words, for the folded line on a phone. */
function balanceSummary(provider: ProviderOut): string {
  const balance = provider.balance;
  if (balance === null) {
    return 'no balance yet';
  }
  switch (balance.status) {
    case 'ok':
      if (balance.account_balance !== null && balance.account_balance !== undefined) {
        return `${money(balance.account_balance, balance.currency)} left`;
      }
      if (balance.key_remaining !== null && balance.key_remaining !== undefined) {
        return `${money(balance.key_remaining, balance.currency)} left`;
      }
      if (balance.account_used !== null && balance.account_used !== undefined) {
        return `spent ${money(balance.account_used, balance.currency)}`;
      }
      return 'ok';
    case 'error':
      return 'error';
    case 'needs_key':
      return 'needs a key';
    case 'unsupported':
      return 'not exposed by the API';
    default:
      return DASH;
  }
}
