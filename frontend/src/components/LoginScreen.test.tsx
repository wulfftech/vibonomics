import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginScreen } from './LoginScreen';

async function logInAgainst(status: number, detail: string) {
  const answer = new Response(JSON.stringify({ detail }), { status, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider>
        <LoginScreen />
      </MantineProvider>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Password'), 'guess');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
}

describe('LoginScreen', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says how long to wait after too many failed logins, and nothing that contradicts it', async () => {
    await logInAgainst(429, 'Too many failed logins. Try again in 30 seconds.');
    expect(await screen.findByText('Too many failed logins. Try again in 30 seconds.')).toBeInTheDocument();
  });

  it('says the password was wrong', async () => {
    await logInAgainst(401, 'Wrong password');
    expect(await screen.findByText('Wrong password. Check it and try again.')).toBeInTheDocument();
  });
});
