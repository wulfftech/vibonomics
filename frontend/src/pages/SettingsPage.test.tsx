import { MantineProvider } from '@mantine/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { SettingsPage } from './SettingsPage';

let canChange = false;
let providerTypes: string[] = ['anthropic', 'openrouter'];
vi.mock('../api/providers', () => ({
  useProviders: () => ({ data: providerTypes.map((type, id) => ({ id, type })) }),
}));
vi.mock('../api/system', () => ({
  useCanChange: () => canChange,
  useLogin: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));
// Only the gate and the tabs are under test; the sections would fetch from the API.
vi.mock('./settings/ProvidersSection', () => ({ ProvidersSection: () => <div>providers section</div> }));
vi.mock('./settings/SubscriptionSection', () => ({ SubscriptionSection: () => <div>claude section</div> }));
vi.mock('./settings/RefreshSection', () => ({ RefreshSection: () => <div>refresh section</div> }));

function Where() {
  const { pathname, search } = useLocation();
  return <div data-testid="where">{pathname + search}</div>;
}

function renderPage(path = '/settings') {
  return render(
    <MantineProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/presets" element={<div>presets page</div>} />
          <Route path="/presets/:slug" element={<div>presets page</div>} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/:section" element={<SettingsPage />} />
          <Route path="/settings/:section/:sub" element={<SettingsPage />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </MantineProvider>,
  );
}

describe('SettingsPage', () => {
  it('asks a visitor for the password instead of showing the settings', () => {
    canChange = false;
    renderPage();
    expect(screen.getByText(/Settings are password protected/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByText('providers section')).not.toBeInTheDocument();
  });

  it('shows the settings once the browser can change things', () => {
    canChange = true;
    renderPage();
    expect(screen.getByText('providers section')).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  });

  it('keeps provider-specific settings in a second row under Providers, not in the first', () => {
    canChange = true;
    providerTypes = ['anthropic', 'openrouter'];
    renderPage();
    const top = screen.getByRole('radiogroup', { name: 'Settings section' });
    expect(Array.from(top.querySelectorAll('label')).map((l) => l.textContent)).toEqual([
      'Providers',
      'Benchmarks',
      'Scoring',
      'Refresh',
      'Testing',
      'General',
    ]);
    // OpenRouter's settings beyond its keys are its presets, which have a page of their own
    const second = screen.getByRole('radiogroup', { name: 'Provider settings' });
    expect(Array.from(second.querySelectorAll('label')).map((l) => l.textContent)).toEqual([
      'All providers',
      'Claude subscription',
    ]);
  });

  it('keeps the Claude subscription in the second row with no Anthropic provider, for the status line alone', () => {
    canChange = true;
    providerTypes = ['openrouter', 'moonshot'];
    renderPage();
    expect(screen.getByText('providers section')).toBeInTheDocument();
    const row = screen.getByRole('radiogroup', { name: 'Provider settings' });
    expect(within(row).getByRole('radio', { name: 'Claude subscription' })).toBeInTheDocument();
  });

  it('opens the Claude subscription from the second row, and goes back to all providers', async () => {
    canChange = true;
    providerTypes = ['anthropic'];
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('radio', { name: 'Claude subscription' }));
    expect(screen.getByText('claude section')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/settings/providers/claude');
    await user.click(screen.getByRole('radio', { name: 'All providers' }));
    expect(screen.getByText('providers section')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/settings\/providers$/);
  });

  it('has no second row on the other sections', () => {
    canChange = true;
    providerTypes = ['anthropic'];
    renderPage('/settings/refresh');
    expect(screen.getByText('refresh section')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Provider settings' })).toBeNull();
  });

  it('sends an old address to where the section moved', () => {
    canChange = true;
    providerTypes = ['anthropic'];
    renderPage('/settings/subscription');
    expect(screen.getByText('claude section')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/settings/providers/claude');
  });

  it.each([
    ['/settings/presets', '/presets'],
    ['/settings/presets/vibonomics-coding', '/presets/vibonomics-coding'],
    ['/settings/providers/openrouter', '/presets'],
  ])('sends the old presets address %s to the Presets page', (from, to) => {
    canChange = true;
    renderPage(from);
    expect(screen.getByText('presets page')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(new RegExp(`^${to}$`));
  });

  it('keeps the query of a link that asks for a provider form', () => {
    canChange = true;
    renderPage('/settings/providers?edit=openrouter');
    expect(screen.getByText('providers section')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/settings/providers?edit=openrouter');
  });

  it('gives the page an h1', () => {
    canChange = true;
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
  });
});
