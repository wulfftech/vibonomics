import { Button, Stack, Text, Title } from '@mantine/core';
import { LayoutList } from 'lucide-react';
import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <Stack gap="md" align="flex-start">
      <Title order={1} size="h2">
        Not found
      </Title>
      <Text size="sm" c="dimmed">
        There is no page at this address. It may have moved, or the link may be wrong.
      </Text>
      <Button component={Link} to="/" variant="default" leftSection={<LayoutList size={16} />}>
        Back to Models
      </Button>
    </Stack>
  );
}
