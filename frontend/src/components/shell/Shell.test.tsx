import { MantineProvider } from '@mantine/core';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthStatus } from '../../api/types';
import { AppLayout } from '../AppLayout';
import { isLocalHost } from './host';
import { documentTitle, pageName } from './pageTitle';
import { UnprotectedBadge } from './UnprotectedBadge';

let auth: AuthStatus = { enabled: false, authenticated: false, open_read: false };
vi.mock('../../api/eventStream', () => ({ useEventStream: () => ({ connected: true, progress: {} }) }));
vi.mock('../../api/system', () => ({
  useAuthStatus: () => ({ data: auth }),
  useLogout: () => ({ mutate: vi.fn(), isPending: false }),
  useRefreshStatus: () => ({ data: { running: [], last: {} } }),
  useSystemStatus: () => ({ data: { instance_name: 'Home lab', version: '0.1.0' } }),
}));

function renderShell(path = '/', page = <p>Models page</p>) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <AppLayout />,
        children: [
          { index: true, element: page },
          { path: 'usage', element: <p>Usage page</p> },
          { path: 'presets', element: <p>Presets page</p> },
          { path: 'settings', element: <p>Settings page</p> },
          { path: 'settings/:section', element: <p>Settings section</p> },
          { path: '*', element: <p>Missing page</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <MantineProvider env="test">
      <RouterProvider router={router} />
    </MantineProvider>,
  );
  return router;
}

beforeEach(() => {
  auth = { enabled: false, authenticated: false, open_read: false };
});

describe('page titles', () => {
  it('names the page, then the instance', () => {
    expect(pageName('/')).toBe('Models');
    expect(pageName('/usage')).toBe('Usage');
    expect(pageName('/presets')).toBe('Presets');
    expect(pageName('/presets/vibonomics-coding')).toBe('Presets');
    expect(pageName('/settings')).toBe('Settings');
    expect(pageName('/settings/providers/openrouter')).toBe('Settings');
    expect(pageName('/nowhere')).toBe('Not found');
    expect(pageName('/usage/extra')).toBe('Not found');
    expect(documentTitle('/usage', 'Home lab')).toBe('Usage · Home lab');
  });

  it('follows the route in the browser tab', async () => {
    const router = renderShell('/usage');
    expect(document.title).toBe('Usage · Home lab');
    await act(() => router.navigate('/nowhere'));
    expect(document.title).toBe('Not found · Home lab');
  });
});

describe('skip link', () => {
  it('is the first stop for the keyboard and moves focus to the main region', async () => {
    const user = userEvent.setup();
    renderShell('/usage');
    await user.tab();
    const link = screen.getByRole('link', { name: 'Skip to content' });
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(document.activeElement?.id).toBe('main-content');
  });

  it('lands on the models table when the page has one', async () => {
    const user = userEvent.setup();
    renderShell(
      '/',
      <div id="models-table" tabIndex={0}>
        table
      </div>,
    );
    await user.tab();
    await user.keyboard('{Enter}');
    expect(document.activeElement?.id).toBe('models-table');
  });
});

describe('navigation', () => {
  it('lists Presets between Usage and Settings', () => {
    renderShell();
    const names = within(screen.getByRole('navigation'))
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names).toEqual(['Models', 'Usage', 'Presets', 'Settings']);
  });
});

describe('keyboard shortcuts', () => {
  it('goes to a page with g and a letter', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.keyboard('gu');
    expect(screen.getByText('Usage page')).toBeInTheDocument();
    await user.keyboard('gp');
    expect(screen.getByText('Presets page')).toBeInTheDocument();
    await user.keyboard('gs');
    expect(screen.getByText('Settings page')).toBeInTheDocument();
    await user.keyboard('gm');
    expect(screen.getByText('Models page')).toBeInTheDocument();
  });

  it('leaves keys alone while typing in a field, or with a modifier held', async () => {
    const user = userEvent.setup();
    renderShell(
      '/',
      <div>
        <p>Models page</p>
        <input aria-label="Search" />
      </div>,
    );
    await user.click(screen.getByRole('textbox', { name: 'Search' }));
    await user.keyboard('gu?');
    expect(screen.getByText('Models page')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(document.body);
    await user.keyboard('{Control>}g{/Control}u');
    expect(screen.getByText('Models page')).toBeInTheDocument();
  });

  it('opens the list of shortcuts with ?, and from the navbar', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.keyboard('?');
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Go to Usage')).toBeInTheDocument();
    expect(within(dialog).getByText('Copy the model id')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: /Keyboard shortcuts/ }));
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });
});

describe('Unprotected badge', () => {
  function renderBadge(hostname: string) {
    const router = createMemoryRouter([{ path: '/', element: <UnprotectedBadge hostname={hostname} /> }]);
    return render(
      <MantineProvider env="test">
        <RouterProvider router={router} />
      </MantineProvider>,
    );
  }

  it('warns when there is no password and the page came from another machine', () => {
    renderBadge('vibonomics.lan');
    const link = screen.getByRole('link', { name: /^Unprotected\. No password is set/ });
    expect(link).toHaveAttribute('href', '/settings/general');
  });

  it('stays away on this machine, and once a password is set', () => {
    renderBadge('127.0.0.1');
    expect(screen.queryByRole('link', { name: /Unprotected/ })).toBeNull();
    auth = { enabled: true, authenticated: true, open_read: false };
    renderBadge('vibonomics.lan');
    expect(screen.queryByRole('link', { name: /Unprotected/ })).toBeNull();
  });

  it('knows the local host names', () => {
    expect(['localhost', '127.0.0.1', '[::1]', 'LOCALHOST'].every(isLocalHost)).toBe(true);
    expect(isLocalHost('192.168.1.5')).toBe(false);
  });

  it('is not shown in the shell when served from localhost', () => {
    renderShell();
    expect(screen.queryByRole('link', { name: /Unprotected/ })).toBeNull();
  });
});
