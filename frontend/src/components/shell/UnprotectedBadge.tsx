import { Badge, Tooltip } from '@mantine/core';
import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router';
import { useAuthStatus } from '../../api/system';
import { isLocalHost, UNPROTECTED_MESSAGE } from './host';

/**
 * A warning in the header when no password is set and the page came from another machine: then anyone on that network
 * can change settings and spend through the keys. It links to Settings, General, which says how to set one.
 */
export function UnprotectedBadge({ hostname = window.location.hostname }: { hostname?: string }) {
  const auth = useAuthStatus();
  if (auth.data === undefined || auth.data.enabled || isLocalHost(hostname)) {
    return null;
  }
  return (
    <Tooltip label={`${UNPROTECTED_MESSAGE} Settings, General says how to set one.`} multiline w={280} withArrow>
      <Badge
        component={Link}
        to="/settings/general"
        color="orange"
        variant="light"
        className="mantine-focus-auto"
        leftSection={<ShieldAlert size={12} aria-hidden />}
        aria-label={`Unprotected. ${UNPROTECTED_MESSAGE} Open Settings, General to set a password.`}
        style={{ cursor: 'pointer' }}
      >
        Unprotected
      </Badge>
    </Tooltip>
  );
}
