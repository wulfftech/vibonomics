import { Button, Checkbox, Combobox, Group, Input, InputBase, ScrollArea, Stack, useCombobox } from '@mantine/core';
import { ChevronDown } from 'lucide-react';
import { providersSummary, storedProviders, tickedProviders } from '../../lib/providerFilter';

/** The providers filter: a box that opens a checkbox list with All on top. An empty value means all. */
export function ProviderFilter({
  value,
  options,
  onChange,
  w,
}: {
  value: string[];
  options: { value: string; label: string }[];
  onChange: (value: string[]) => void;
  w?: string | number | Record<string, string | number>;
}) {
  const combobox = useCombobox();
  const all = options.map((o) => o.value);
  const ticked = tickedProviders(value, all);
  const everyone = ticked.length === all.length;

  return (
    <Combobox store={combobox} withinPortal width={260} position="bottom-start">
      <Combobox.Target>
        <InputBase
          component="button"
          type="button"
          label="Providers"
          pointer
          w={w}
          rightSection={<ChevronDown size={14} />}
          rightSectionPointerEvents="none"
          onClick={() => combobox.toggleDropdown()}
          aria-haspopup="dialog"
          aria-expanded={combobox.dropdownOpened}
        >
          {options.length ? providersSummary(value, options) : <Input.Placeholder>All</Input.Placeholder>}
        </InputBase>
      </Combobox.Target>
      <Combobox.Dropdown role="dialog" aria-label="Providers">
        <ScrollArea.Autosize mah={320} type="auto" p="xs">
          <Stack gap={6}>
            <Checkbox
              label="All"
              checked={everyone}
              indeterminate={!everyone}
              // Ticking All shows every provider; unticking it is meaningless, so it only ever selects all.
              onChange={() => onChange([])}
            />
            <Checkbox.Group
              value={ticked}
              // Unticking the last box does nothing: an empty list would read as all again.
              onChange={(next) => next.length > 0 && onChange(storedProviders(next, all))}
            >
              <Stack gap={6} pl="md">
                {options.map((o) => (
                  <Group key={o.value} justify="space-between" wrap="nowrap" gap="xs">
                    <Checkbox value={o.value} label={o.label} />
                    <Button
                      variant="subtle"
                      size="compact-xs"
                      aria-label={`Only ${o.label}`}
                      onClick={() => onChange(storedProviders([o.value], all))}
                    >
                      Only
                    </Button>
                  </Group>
                ))}
              </Stack>
            </Checkbox.Group>
          </Stack>
        </ScrollArea.Autosize>
      </Combobox.Dropdown>
    </Combobox>
  );
}
