import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChangeOnly, ReadOnlyNote } from './ChangeOnly';

let canChange = true;
vi.mock('../api/system', () => ({ useCanChange: () => canChange }));

afterEach(() => {
  canChange = true;
});

function renderButton() {
  return render(
    <MantineProvider>
      <ChangeOnly reason="Log in to refresh">{(blocked) => <button disabled={blocked}>Refresh</button>}</ChangeOnly>
    </MantineProvider>,
  );
}

describe('ChangeOnly', () => {
  it('leaves the control enabled for someone who can change things', () => {
    renderButton();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  });

  it('disables it for a visitor', () => {
    canChange = false;
    renderButton();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
  });

  it('gives a visitor a tab stop that carries the reason, since the disabled button cannot take focus', () => {
    canChange = false;
    renderButton();
    const wrapper = screen.getByRole('button', { name: 'Refresh' }).parentElement;
    expect(wrapper).toHaveAttribute('tabindex', '0');
    expect(wrapper).toHaveTextContent('Log in to refresh');
  });

  it('shows one visible read-only note, and only to a visitor', () => {
    const { rerender } = render(
      <MantineProvider>
        <ReadOnlyNote />
      </MantineProvider>,
    );
    expect(screen.queryByText('Read-only: log in to change')).toBeNull();
    canChange = false;
    rerender(
      <MantineProvider>
        <ReadOnlyNote />
      </MantineProvider>,
    );
    expect(screen.getByText('Read-only: log in to change')).toBeInTheDocument();
  });
});
