import { Button, Card, Center, Group, PasswordInput, Stack, Text, Title, type TitleOrder } from '@mantine/core';
import { useState } from 'react';
import { ApiError } from '../api/client';
import { useLogin } from '../api/system';
import { VibonomicsMark } from './VibonomicsMark';

/** What the password field says when a login fails: the problem, then what to do about it. */
function loginErrorMessage(error: Error | null): string | undefined {
  if (error === null) {
    return undefined;
  }
  if (error instanceof ApiError && error.status === 401) {
    return 'Wrong password. Check it and try again.';
  }
  if (error instanceof ApiError && error.status === 429) {
    return error.message; // says how long to wait
  }
  return `${error.message} Try again in a minute.`;
}

/**
 * The password form. `note` says what the password is for. `headingOrder` is 1 when the card is the whole page and 2
 * (the default) when it sits under a page title.
 */
export function LoginCard({ note, headingOrder = 2 }: { note: string; headingOrder?: TitleOrder }) {
  const login = useLogin();
  const [password, setPassword] = useState('');

  return (
    <Card withBorder padding="lg" w={360} maw="100%">
      <form
        aria-label="Log in"
        onSubmit={(event) => {
          event.preventDefault();
          login.mutate(password);
        }}
      >
        <Stack gap="md">
          <Group gap="sm" wrap="nowrap">
            <VibonomicsMark size={20} decorative />
            <Title order={headingOrder} size="h3">
              Vibonomics
            </Title>
          </Group>
          <Text size="sm" c="dimmed">
            {note}
          </Text>
          <PasswordInput
            label="Password"
            autoComplete="current-password"
            value={password}
            autoFocus
            error={loginErrorMessage(login.error)}
            onChange={(event) => setPassword(event.currentTarget.value)}
          />
          <Button type="submit" loading={login.isPending} disabled={password === ''}>
            Log in
          </Button>
        </Stack>
      </form>
    </Card>
  );
}

/** Shown when `VIBONOMICS_PASSWORD` is set, reading is not open, and this browser has no session yet. */
export function LoginScreen() {
  return (
    <Center mih="100dvh" p="md">
      <LoginCard headingOrder={1} note="Password protected." />
    </Center>
  );
}
