import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calls, fetchMock, item, renderSection, serve } from './settings/presetTestKit';

const SLUG = 'vibonomics-best-value';

beforeEach(() => {
  fetchMock.mockReset();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('PresetsPage for a visitor', () => {
  it('lists each preset address with what it points at now, read only, and never asks for the catalogue', async () => {
    serve({
      canChange: false,
      items: [item(), item({ slug: 'vibonomics-cheap', enabled: false })],
      state: {
        [SLUG]: {
          model_id: 'deepseek/flash',
          version: 5,
          applied_at: new Date(Date.now() - 3_600_000).toISOString(),
          last_run_at: null,
          last_status: 'applied',
          last_message: null,
          last_trigger: 'schedule',
        },
      },
    });
    renderSection();
    const table = within(await screen.findByRole('table', { name: 'Presets' }));
    const rows = table.getAllByRole('row');
    expect(rows).toHaveLength(3);

    expect(within(rows[1]).getByText(`@preset/${SLUG}`)).toBeInTheDocument();
    expect(within(rows[1]).getByRole('button', { name: `Copy @preset/${SLUG}` })).toBeInTheDocument();
    expect(within(rows[1]).getByRole('link', { name: 'Open deepseek/flash on OpenRouter' })).toBeInTheDocument();
    expect(within(rows[1]).getByText(/v5, written/)).toBeInTheDocument();
    expect(within(rows[1]).getByText('Agentic coding, overall score')).toBeInTheDocument();

    expect(within(rows[2]).getByText('@preset/vibonomics-cheap')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Not on OpenRouter yet')).toBeInTheDocument();

    // nothing that changes anything, and nothing that is the owner's alone
    expect(screen.queryByRole('button', { name: 'New preset' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Preview' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
    expect(calls('api/presets/catalog')).toHaveLength(0);
    expect(calls('api/providers')).toHaveLength(0);
    expect(screen.getByText(/Log in for the full lineup and settings/)).toBeInTheDocument();
  });

  it('says so when the instance keeps no presets', async () => {
    serve({ canChange: false, items: [] });
    renderSection();
    expect(await screen.findByText('This instance keeps no presets yet.')).toBeInTheDocument();
  });

  it('gives a visitor the same h1', async () => {
    serve({ canChange: false });
    renderSection();
    expect(await screen.findByRole('heading', { level: 1, name: 'Presets' })).toBeInTheDocument();
  });
});

describe('PresetsPage when the session has run out', () => {
  it('shows the read-only view instead of an error when the catalogue answers 401, and does not ask again', async () => {
    serve({ catalog: { status: 401 } });
    renderSection();
    await waitFor(() => expect(screen.getByRole('table', { name: 'Presets' })).toBeInTheDocument());
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(screen.getByRole('table', { name: 'Presets' })).toBeInTheDocument();
    expect(screen.queryByText(/Not authenticated/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Presets' })).toBeNull();
    expect(calls('api/presets/catalog')).toHaveLength(1);
  });
});
