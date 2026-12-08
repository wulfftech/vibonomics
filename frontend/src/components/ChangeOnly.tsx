import { Group, Text, Tooltip, VisuallyHidden } from '@mantine/core';
import { Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCanChange } from '../api/system';

/**
 * Wraps a control that changes something. A visitor to an instance that is open to read gets it disabled, with
 * the reason beside it. A disabled button can neither show a tooltip nor take focus, so the wrapper does both: it
 * becomes a tab stop that opens the reason on focus, hover or touch, and screen readers read the reason with it.
 *
 * Where several controls sit together under one `ReadOnlyNote`, pass `noted`: the note already says why, so the
 * wrapper keeps the hover tooltip but adds no tab stop of its own.
 */
export function ChangeOnly({
  reason,
  noted = false,
  children,
}: {
  reason: string;
  noted?: boolean;
  children: (blocked: boolean) => ReactNode;
}) {
  const canChange = useCanChange();
  const focusable = !canChange && !noted;
  return (
    <Tooltip label={reason} disabled={canChange} withArrow>
      <span
        tabIndex={focusable ? 0 : undefined}
        className={focusable ? 'mantine-focus-auto' : undefined}
        style={{ display: 'inline-flex', borderRadius: 'var(--mantine-radius-md)' }}
      >
        {children(!canChange)}
        {focusable && <VisuallyHidden>{reason}</VisuallyHidden>}
      </span>
    </Tooltip>
  );
}

/** One visible line that explains every disabled control near it, for a visitor who can only read. */
export function ReadOnlyNote({ children = 'Read-only: log in to change' }: { children?: ReactNode }) {
  const canChange = useCanChange();
  if (canChange) {
    return null;
  }
  return (
    <Group gap={4} wrap="nowrap">
      <Lock size={12} aria-hidden style={{ color: 'var(--mantine-color-dimmed)', flex: 'none' }} />
      <Text size="xs" c="dimmed">
        {children}
      </Text>
    </Group>
  );
}
