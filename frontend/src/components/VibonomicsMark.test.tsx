import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { VibonomicsMark } from './VibonomicsMark';

describe('VibonomicsMark', () => {
  it('is a 16 px image named for what it says, drawn from the favicon', () => {
    render(
      <MantineProvider>
        <VibonomicsMark />
      </MantineProvider>,
    );
    const mark = screen.getByRole('img', { name: 'Managed by Vibonomics' });
    expect(mark).toHaveAttribute('width', '16');
    expect(mark).toHaveAttribute('height', '16');
    expect(mark.querySelectorAll('path')).toHaveLength(2);
    expect(mark.querySelector('path')).toHaveAttribute('d', 'M3 3v16a2 2 0 0 0 2 2h16');
  });

  it('explains itself on hover', async () => {
    const user = userEvent.setup();
    // env="test" turns off Mantine's transitions, so the tooltip opens at once instead of after an animation that a
    // loaded full run can stretch past any sensible wait.
    render(
      <MantineProvider env="test">
        <VibonomicsMark size={20} />
      </MantineProvider>,
    );
    const mark = screen.getByRole('img', { name: 'Managed by Vibonomics' });
    expect(mark).toHaveAttribute('width', '20');
    await user.hover(mark);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Managed by Vibonomics');
  });
});

describe('VibonomicsMark decorative', () => {
  it('is hidden from screen readers and has no tooltip, for the logo beside the product name', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MantineProvider>
        <VibonomicsMark decorative size={20} />
      </MantineProvider>,
    );
    expect(screen.queryByRole('img')).toBeNull();
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '20');
    await user.hover(svg as SVGSVGElement);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
