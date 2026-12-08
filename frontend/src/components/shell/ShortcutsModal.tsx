import { Group, Kbd, Modal, Stack, Table, Text, Title } from '@mantine/core';
import { Fragment } from 'react';
import { GO_TO, MODELS_SHORTCUTS } from './shortcuts';

const ANYWHERE: { keys: string[][]; action: string }[] = [
  ...Object.entries(GO_TO).map(([key, { page }]) => ({ keys: [['g', key]], action: `Go to ${page}` })),
  { keys: [['?']], action: 'Show these shortcuts' },
];

/** `keys` is a list of alternatives, each a sequence pressed one after the other. */
function Keys({ keys }: { keys: string[][] }) {
  return (
    <Group gap={6} wrap="wrap">
      {keys.map((sequence, i) => (
        <Fragment key={sequence.join(' ')}>
          {i > 0 && (
            <Text span size="xs" c="dimmed">
              or
            </Text>
          )}
          <Group gap={4} wrap="nowrap">
            {sequence.map((key, j) => (
              <Fragment key={key}>
                {j > 0 && (
                  <Text span size="xs" c="dimmed">
                    then
                  </Text>
                )}
                <Kbd size="sm">{key}</Kbd>
              </Fragment>
            ))}
          </Group>
        </Fragment>
      ))}
    </Group>
  );
}

function ShortcutTable({ title, rows }: { title: string; rows: { keys: string[][]; action: string }[] }) {
  return (
    <Stack gap={6}>
      <Title order={3} size="h5">
        {title}
      </Title>
      <Table verticalSpacing={6} aria-label={title}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th w="45%">Keys</Table.Th>
            <Table.Th>Action</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((row) => (
            <Table.Tr key={row.action}>
              <Table.Td>
                <Keys keys={row.keys} />
              </Table.Td>
              <Table.Td>
                <Text size="sm">{row.action}</Text>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}

/** Every keyboard shortcut in one place, opened with `?` or from the navbar. */
export function ShortcutsModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} title="Keyboard shortcuts" size="md">
      <Stack gap="lg">
        <Text size="sm" c="dimmed">
          None of these fire while you type in a field.
        </Text>
        <ShortcutTable title="Anywhere" rows={ANYWHERE} />
        <ShortcutTable title="On the Models page" rows={MODELS_SHORTCUTS} />
      </Stack>
    </Modal>
  );
}
