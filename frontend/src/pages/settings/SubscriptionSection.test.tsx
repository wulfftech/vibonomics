import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SubscriptionSection } from './SubscriptionSection';

const BODY = {
  ingest_token: 'token-for-the-test',
  statusline_command: 'curl token-for-the-test',
  docs_url: 'https://example.com',
  snapshot: null,
};

describe('SubscriptionSection', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks before it replaces the ingest token', async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(
        new Response(JSON.stringify(url === 'api/providers' ? [] : BODY), {
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const posts = () =>
      fetchMock.mock.calls.filter((call) => (call as unknown as [string, RequestInit?])[1]?.method === 'POST');
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MantineProvider>
          <MemoryRouter>
            <SubscriptionSection />
          </MemoryRouter>
        </MantineProvider>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Rotate ingest token' }));
    let dialog = within(await screen.findByRole('dialog', { name: 'Rotate the ingest token?' }));
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posts()).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Rotate ingest token' }));
    dialog = within(await screen.findByRole('dialog', { name: 'Rotate the ingest token?' }));
    await user.click(dialog.getByRole('button', { name: 'Rotate token' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });
});
