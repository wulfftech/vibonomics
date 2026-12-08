import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ErrorState } from './DataState';

function renderError(props: Parameters<typeof ErrorState>[0]) {
  render(
    <MantineProvider>
      <ErrorState {...props} />
    </MantineProvider>,
  );
}

describe('ErrorState', () => {
  it('tells a visitor what to do when the caller has no message', () => {
    renderError({});
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText(/Try again in a minute\. If it keeps failing, tell whoever runs/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('names what failed, and retries on request', async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    renderError({ subject: 'the models', message: 'Database is locked', onRetry });
    expect(screen.getByText('Could not load the models')).toBeInTheDocument();
    expect(screen.getByText('Database is locked')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('keeps a title the caller gives', () => {
    renderError({ title: 'The run failed', subject: 'ignored' });
    expect(screen.getByText('The run failed')).toBeInTheDocument();
  });
});
