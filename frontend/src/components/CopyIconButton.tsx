import { ActionIcon, Tooltip, type ActionIconProps } from '@mantine/core';
import { Check, Copy, X } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';
import { useCopyText } from '../lib/clipboard';

/**
 * A small copy-to-clipboard icon button; clicks don't reach the row underneath. Other button props (`tabIndex`,
 * `style`, data attributes) go to the button.
 */
export function CopyIconButton({
  value,
  label = 'Copy',
  size = 'sm',
  ...others
}: {
  value: string;
  label?: string;
  size?: ActionIconProps['size'];
} & Omit<ComponentPropsWithoutRef<'button'>, 'value' | 'onClick' | 'color' | 'children'>) {
  const { copied, failed, copy } = useCopyText();
  return (
    <Tooltip label={copied ? 'Copied' : failed ? "Couldn't copy" : label} withArrow>
      <ActionIcon
        variant="subtle"
        color={copied ? 'teal' : failed ? 'red' : 'gray'}
        size={size}
        aria-label={label}
        {...others}
        onClick={(event) => {
          event.stopPropagation();
          void copy(value, event.currentTarget.parentElement ?? undefined);
        }}
      >
        {copied ? <Check size={14} /> : failed ? <X size={14} /> : <Copy size={14} />}
      </ActionIcon>
    </Tooltip>
  );
}
