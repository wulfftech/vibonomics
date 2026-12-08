import { Alert, Button, Center, Loader, Stack, Text } from '@mantine/core';
import { CircleAlert, RotateCw } from 'lucide-react';

/** The loading, empty and error states every data view shares. */

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <Center py="xl">
      <Stack align="center" gap="xs">
        <Loader size="sm" />
        <Text c="dimmed" size="sm">
          {label}
        </Text>
      </Stack>
    </Center>
  );
}

/** Said when the caller has no message of its own. A visitor reads it too, and has no server log to check. */
export const ERROR_FALLBACK = 'Try again in a minute. If it keeps failing, tell whoever runs this instance.';

export interface ErrorStateProps {
  /** The whole heading. Wins over `subject`. */
  title?: string;
  /** What failed to load, as a phrase ("spend history"): the heading becomes "Could not load spend history". */
  subject?: string;
  message?: string;
  /** Shows a Retry button that calls this. */
  onRetry?: () => void;
  /** Spins the Retry button while the retry is in flight. */
  retrying?: boolean;
}

export function ErrorState({ title, subject, message, onRetry, retrying = false }: ErrorStateProps) {
  const heading = title ?? (subject ? `Could not load ${subject}` : 'Something went wrong');
  return (
    <Alert color="red" icon={<CircleAlert size={16} />} title={heading}>
      <Stack gap="xs" align="flex-start">
        <Text size="sm" inherit>
          {message ?? ERROR_FALLBACK}
        </Text>
        {onRetry && (
          <Button size="xs" variant="default" leftSection={<RotateCw size={14} />} loading={retrying} onClick={onRetry}>
            Retry
          </Button>
        )}
      </Stack>
    </Alert>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <Center py="xl">
      <Text c="dimmed" size="sm">
        {message}
      </Text>
    </Center>
  );
}
