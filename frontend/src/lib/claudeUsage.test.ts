import { describe, expect, it } from 'vitest';
import { claudeUsage, resetLabel, usageColor } from './claudeUsage';
import type { ProviderOut, SubscriptionSnapshot } from '../api/types';

const snapshot: SubscriptionSnapshot = {
  source: 'claude-code',
  received_at: new Date().toISOString(),
  windows: [
    {
      key: 'five_hour',
      label: '5-hour session',
      used_percentage: 23.5,
      resets_at: new Date(Date.now() + 2 * 3600_000).toISOString(),
    },
    { key: 'seven_day', label: 'Weekly', used_percentage: 80, resets_at: '2030-01-01T00:00:00Z' },
  ],
  model: 'Opus',
};

describe('resetLabel', () => {
  it('uses relative time for near resets', () => {
    const soon = new Date(Date.now() + 2 * 3600_000).toISOString();
    expect(resetLabel(soon)).toBe('in 2 h');
  });

  it('shows the date for implausible far-future resets', () => {
    expect(resetLabel('2030-01-01T00:00:00Z')).toBe('on 2030-01-01');
  });

  it('returns null without a value', () => {
    expect(resetLabel(null)).toBeNull();
    expect(resetLabel(undefined)).toBeNull();
    expect(resetLabel('not a date')).toBeNull();
  });
});

describe('usageColor', () => {
  it('escalates with usage', () => {
    expect(usageColor(10)).toBe('teal');
    expect(usageColor(50)).toBe('yellow');
    expect(usageColor(75)).toBe('orange');
    expect(usageColor(95)).toBe('red');
  });
});

describe('claudeUsage', () => {
  it('prefers live windows and keeps login-token credits', () => {
    const providers = [
      {
        id: 1,
        type: 'anthropic',
        balance: {
          details: {
            subscription: {
              windows: [{ key: 'five_hour', label: '5-hour', used_percentage: 1, resets_at: null }],
              extra_usage: { used: 12.5, limit: 20, utilization: 0.625, currency: 'USD', monthly: true },
              plan: 'max',
            },
          },
          fetched_at: new Date().toISOString(),
        },
      } as unknown as ProviderOut,
    ];
    const usage = claudeUsage(snapshot, providers);
    expect(usage?.live).toBe(true);
    expect(usage?.windows[0].label).toBe('5-hour session');
    expect(usage?.extra?.used).toBe(12.5);
    expect(usage?.plan).toBe('max');
  });

  it('returns null when there is nothing to show', () => {
    expect(claudeUsage(null, [])).toBeNull();
  });

  const now = Date.parse('2026-12-24T12:00:00Z');
  const hours = (n: number) => new Date(now + n * 3600_000).toISOString();
  const token = (fetched_at: string, resets_at: string) => [
    {
      id: 1,
      type: 'anthropic',
      balance: {
        details: {
          subscription: { windows: [{ key: 'seven_day', label: 'Weekly', used_percentage: 5, resets_at }] },
        },
        fetched_at,
      },
    } as unknown as ProviderOut,
  ];
  const pushed = (received_at: string): SubscriptionSnapshot => ({
    source: 'claude-code',
    received_at,
    windows: [
      { key: 'five_hour', label: '5-hour session', used_percentage: 90, resets_at: hours(-20) },
      { key: 'seven_day', label: 'Weekly', used_percentage: 80, resets_at: hours(48) },
    ],
    session: { cost_usd: 3 },
  });

  it('drops the windows whose reset has passed, and is not live once the pushes stop', () => {
    const usage = claudeUsage(pushed(hours(-24)), [], now);
    expect(usage?.windows.map((w) => w.key)).toEqual(['seven_day']);
    expect(usage).toMatchObject({ live: false, source: 'claude-code', updatedAt: hours(-24), session: null });
  });

  it('shows newer login-token data over a snapshot from a closed session', () => {
    const usage = claudeUsage(pushed(hours(-24)), token(hours(-0.5), hours(48)), now);
    expect(usage?.windows.map((w) => w.used_percentage)).toEqual([5]);
    expect(usage).toMatchObject({ live: false, source: 'login-token', updatedAt: hours(-0.5) });
  });

  it('keeps an old snapshot that is still newer than the login-token data', () => {
    const usage = claudeUsage(pushed(hours(-1)), token(hours(-3), hours(48)), now);
    expect(usage).toMatchObject({ live: false, source: 'claude-code' });
  });

  it('follows a snapshot that has just arrived', () => {
    const usage = claudeUsage(pushed(hours(-0.05)), token(hours(-0.01), hours(48)), now);
    expect(usage).toMatchObject({ live: true, source: 'claude-code', session: { cost_usd: 3 } });
  });
});
