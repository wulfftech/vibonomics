import { Button, Checkbox, Menu, Stack, Text } from '@mantine/core';
import { Columns3 } from 'lucide-react';
import { COLUMNS, DEFAULT_VISIBLE, FIXED_COLUMNS, type ColumnId } from './columns';

/** Show or hide the table's columns. Select and Model always show; the choice is kept in the browser. */
export function ColumnMenu({
  visible,
  onChange,
}: {
  visible: readonly ColumnId[];
  onChange: (next: ColumnId[]) => void;
}) {
  const optional = COLUMNS.filter((column) => !FIXED_COLUMNS.has(column.id));
  const shown = optional.filter((column) => visible.includes(column.id)).length;
  return (
    <Menu position="bottom-end" withinPortal closeOnItemClick={false}>
      <Menu.Target>
        <Button variant="default" size="xs" leftSection={<Columns3 size={14} />}>
          Columns ({shown} of {optional.length})
        </Button>
      </Menu.Target>
      <Menu.Dropdown miw={220}>
        <Menu.Label>Show columns</Menu.Label>
        <Stack gap={8} px="sm" py={6}>
          <Checkbox size="xs" label="Model (always shown)" checked disabled />
          {optional.map((column) => (
            <Checkbox
              key={column.id}
              size="xs"
              label={column.label}
              checked={visible.includes(column.id)}
              onChange={(event) => {
                const on = event.currentTarget.checked;
                onChange(
                  on
                    ? COLUMNS.map((c) => c.id).filter((id) => id === column.id || visible.includes(id))
                    : visible.filter((id) => id !== column.id),
                );
              }}
            />
          ))}
        </Stack>
        <Menu.Divider />
        <Menu.Item onClick={() => onChange([...DEFAULT_VISIBLE])}>
          <Text size="sm">Reset to the default columns</Text>
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
