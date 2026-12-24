import type {
  ExtraUsage,
  ProviderOut,
  SessionStats,
  SpendLimit,
  SubscriptionSnapshot,
  SubscriptionWindow,
} from '../api/types';
import { parseDate, relativeTime } from './format';

export interface ClaudeUsage {
  windows: SubscriptionWindow[];
  extra: ExtraUsage | null;
  spendLimit: SpendLimit | null;
  session: SessionStats | null;
  plan: string | null;
  /** Claude Code is pushing now: its last snapshot is only minutes old. */
  live: boolean;
  /** Where the windows come from. */
  source: 'claude-code' | 'login-token';
  updatedAt: string | null;
  error: string | null;
  model: string | null;
}

/** Claude Code pushes on every status-line update, so a snapshot older than this is from a session that has ended. */
const LIVE_MS = 5 * 60_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The Anthropic provider's balance details carry login-token usage, if one is configured. */
function oauthUsage(providers: ProviderOut[]): {
  windows: SubscriptionWindow[];
  extra: ExtraUsage | null;
  spendLimit: SpendLimit | null;
  plan: string | null;
  error: string | null;
  updatedAt: string | null;
} | null {
  const anthropic = providers.find((provider) => provider.type === 'anthropic');
  const details = anthropic?.balance?.details;
  if (!isRecord(details)) {
    return null;
  }
  const subscription = isRecord(details.subscription) ? details.subscription : null;
  if (subscription === null) {
    const error = typeof details.subscription_error === 'string' ? details.subscription_error : null;
    return error
      ? {
          windows: [],
          extra: null,
          spendLimit: null,
          plan: null,
          error,
          updatedAt: anthropic?.balance?.fetched_at ?? null,
        }
      : null;
  }
  return {
    windows: Array.isArray(subscription.windows) ? (subscription.windows as SubscriptionWindow[]) : [],
    extra: isRecord(subscription.extra_usage) ? (subscription.extra_usage as ExtraUsage) : null,
    spendLimit: isRecord(subscription.spend_limit) ? (subscription.spend_limit as SpendLimit) : null,
    plan: typeof subscription.plan === 'string' ? subscription.plan : null,
    error: typeof details.subscription_error === 'string' ? details.subscription_error : null,
    updatedAt: anthropic?.balance?.fetched_at ?? null,
  };
}

/** Whether a window or limit still counts: past its reset the figure is about a period that has ended. */
function current(entry: { resets_at?: string | null }, now: number): boolean {
  const resets = parseDate(entry.resets_at ?? null);
  return resets === null || resets.getTime() > now;
}

/**
 * Merge Claude Code's status-line snapshot with login-token data from the Anthropic provider. A live snapshot leads,
 * and otherwise the newer of the two; what the leading one lacks comes from the other.
 */
export function claudeUsage(
  snapshot: SubscriptionSnapshot | null,
  providers: ProviderOut[],
  now: number = Date.now(),
): ClaudeUsage | null {
  const oauth = oauthUsage(providers);
  if (snapshot === null && oauth === null) {
    return null;
  }
  const time = (value: string | null | undefined) => parseDate(value ?? null)?.getTime() ?? 0;
  const live = snapshot !== null && now - time(snapshot.received_at) < LIVE_MS;
  const pushed = snapshot && {
    source: 'claude-code' as const,
    windows: (snapshot.windows ?? []).filter((entry) => current(entry, now)),
    extra: snapshot.extra_usage ?? null,
    spendLimit: snapshot.spend_limit && current(snapshot.spend_limit, now) ? snapshot.spend_limit : null,
    plan: snapshot.plan ?? null,
    updatedAt: snapshot.received_at ?? null,
  };
  const fetched = oauth && {
    ...oauth,
    source: 'login-token' as const,
    windows: oauth.windows.filter((entry) => current(entry, now)),
    spendLimit: oauth.spendLimit && current(oauth.spendLimit, now) ? oauth.spendLimit : null,
  };
  const pushedLeads = live || time(pushed?.updatedAt) >= time(fetched?.updatedAt);
  const sources = (pushedLeads ? [pushed, fetched] : [fetched, pushed]).filter((entry) => entry !== null);
  const lead = sources.find((entry) => entry.windows.length > 0) ?? sources[0];
  const other = sources.find((entry) => entry !== lead);
  return {
    windows: lead.windows,
    extra: lead.extra ?? other?.extra ?? null,
    spendLimit: lead.spendLimit ?? other?.spendLimit ?? null,
    // The session's cost and context are the open session's, so they go when it does.
    session: live ? (snapshot.session ?? null) : null,
    plan: lead.plan ?? other?.plan ?? null,
    live,
    source: lead.source,
    updatedAt: lead.updatedAt,
    error: oauth?.error ?? null,
    model: live ? (snapshot.model ?? null) : null,
  };
}

export function usageColor(percent: number): string {
  if (percent >= 90) {
    return 'red';
  }
  if (percent >= 70) {
    return 'orange';
  }
  if (percent >= 40) {
    return 'yellow';
  }
  return 'teal';
}

/**
 * Relative reset ("in 4 h") for normal windows. A reset more than 30 days away is almost always a
 * bogus timestamp (or a badly skewed clock), so show the date instead of "in 3 years".
 */
export function resetLabel(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const date = parseDate(value);
  if (date === null) {
    return null;
  }
  const days = (date.getTime() - Date.now()) / 86_400_000;
  if (days > 30) {
    return `on ${date.toISOString().slice(0, 10)}`;
  }
  return relativeTime(value);
}
