import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { providersSummary, storedProviders, tickedProviders } from '../../lib/providerFilter';
import { ProviderFilter } from './ProviderFilter';

const OPTIONS = [
  { value: '1', label: 'OpenRouter' },
  { value: '2', label: 'Groq' },
  { value: '3', label: 'Zed' },
];
const ALL = OPTIONS.map((o) => o.value);

describe('providerFilter', () => {
  it('shows every provider ticked when the filter is empty or names only gone providers', () => {
    expect(tickedProviders([], ALL)).toEqual(ALL);
    expect(tickedProviders(['9'], ALL)).toEqual(ALL);
    expect(tickedProviders(['2'], ALL)).toEqual(['2']);
  });

  it('stores every provider, or none, as all', () => {
    expect(storedProviders(ALL, ALL)).toEqual([]);
    expect(storedProviders([], ALL)).toEqual([]);
    expect(storedProviders(['3', '1'], ALL)).toEqual(['1', '3']);
  });

  it('sums up the pick in the closed box', () => {
    expect(providersSummary([], OPTIONS)).toBe('All');
    expect(providersSummary(['2'], OPTIONS)).toBe('Groq');
    expect(providersSummary(['1', '2'], OPTIONS)).toBe('2 of 3');
  });
});

function Harness() {
  const [value, setValue] = useState<string[]>([]);
  return (
    <MantineProvider env="test">
      <ProviderFilter value={value} options={OPTIONS} onChange={setValue} />
      <output>{JSON.stringify(value)}</output>
    </MantineProvider>
  );
}

describe('ProviderFilter', () => {
  it('unticks one provider, picks only one, and goes back to all', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: /Providers/ }));

    expect(screen.getByRole('checkbox', { name: 'All' })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Groq' }));
    expect(screen.getByRole('status')).toHaveTextContent('["1","3"]');
    expect(screen.getByRole('checkbox', { name: 'All' })).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Only Zed' }));
    expect(screen.getByRole('status')).toHaveTextContent('["3"]');
    await user.click(screen.getByRole('checkbox', { name: 'Zed' }));
    expect(screen.getByRole('status')).toHaveTextContent('["3"]');
    expect(screen.getByRole('checkbox', { name: 'Zed' })).toBeChecked();

    await user.click(screen.getByRole('checkbox', { name: 'All' }));
    expect(screen.getByRole('status')).toHaveTextContent('[]');
    expect(screen.getByRole('checkbox', { name: 'Groq' })).toBeChecked();
  });
});
