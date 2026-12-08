import {
  ActionIcon,
  AppShell,
  Badge,
  Burger,
  Button,
  Group,
  Kbd,
  Loader,
  NavLink as MantineNavLink,
  Text,
  Tooltip,
  useMantineColorScheme,
  VisuallyHidden,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
  ChartNoAxesColumn,
  Keyboard,
  LayoutList,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  Settings,
  SlidersHorizontal,
  Sun,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useEventStream } from '../api/eventStream';
import { useAuthStatus, useLogout, useRefreshStatus, useSystemStatus } from '../api/system';
import { documentTitle } from './shell/pageTitle';
import { useShortcuts } from './shell/shortcuts';
import { ShortcutsModal } from './shell/ShortcutsModal';
import { MAIN_ID } from './shell/skip';
import { SkipLink } from './shell/SkipLink';
import { UnprotectedBadge } from './shell/UnprotectedBadge';
import { TipTarget } from './TipTarget';
import { VibonomicsMark } from './VibonomicsMark';

const NAV_ITEMS = [
  { to: '/', label: 'Models', icon: LayoutList, match: (path: string) => path === '/' || path.startsWith('/models') },
  { to: '/usage', label: 'Usage', icon: ChartNoAxesColumn, match: (path: string) => path.startsWith('/usage') },
  {
    to: '/presets',
    label: 'Presets',
    icon: SlidersHorizontal,
    match: (path: string) => path === '/presets' || path.startsWith('/presets/'),
  },
  { to: '/settings', label: 'Settings', icon: Settings, match: (path: string) => path.startsWith('/settings') },
] as const;

const REFRESH_LABELS: Record<string, string> = {
  models: 'Refreshing models…',
  benchmarks: 'Refreshing benchmarks…',
  balances: 'Refreshing balances…',
  usage: 'Refreshing spend history…',
};

/** In the order the button steps through them. `auto` follows the OS, which a plain light/dark toggle never could. */
const SCHEME_CYCLE = [
  { value: 'auto', label: 'Match system', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
] as const;

/** Steps through following the system, light and dark. Mantine keeps the choice under the same key as before. */
export function ColorSchemeToggle() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const index = Math.max(
    0,
    SCHEME_CYCLE.findIndex((choice) => choice.value === colorScheme),
  );
  const current = SCHEME_CYCLE[index];
  const next = SCHEME_CYCLE[(index + 1) % SCHEME_CYCLE.length];
  const label = `Colour scheme: ${current.label}. Switch to ${next.label}`;
  return (
    <Tooltip label={label}>
      <ActionIcon variant="default" size="lg" aria-label={label} onClick={() => setColorScheme(next.value)}>
        <current.icon size={16} />
      </ActionIcon>
    </Tooltip>
  );
}

const DISCONNECTED_MESSAGE = 'Live updates disconnected';
const DISCONNECTED_GRACE_MS = 2000;

/** `active`, but only once it has stayed true for `delayMs`; false again the moment it stops. */
function useAfterGrace(active: boolean, delayMs: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const timer = setTimeout(() => setElapsed(true), delayMs);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [active, delayMs]);
  return active && elapsed;
}

function RefreshIndicator() {
  const status = useRefreshStatus();
  const { progress } = useEventStream();
  const running = status.data?.running ?? [];
  const kind = ['models', 'benchmarks', 'balances', 'usage'].find((k) => running.includes(k));
  if (kind === undefined) {
    return null;
  }
  const detail = progress[kind];
  return (
    <Tooltip label={detail ? `Fetching ${detail}` : REFRESH_LABELS[kind]} disabled={!detail}>
      <TipTarget>
        <Group gap={6} wrap="nowrap" role="status" aria-live="polite">
          <Loader size={14} />
          <Text size="sm" c="dimmed" visibleFrom="sm">
            {REFRESH_LABELS[kind]}
          </Text>
        </Group>
      </TipTarget>
    </Tooltip>
  );
}

/** Log out when there is a session; otherwise a way to the login that unlocks Settings and every change. */
function SessionControl() {
  const auth = useAuthStatus();
  const logout = useLogout();
  if (!auth.data?.enabled) {
    return null;
  }
  if (auth.data.authenticated) {
    return (
      <Button
        variant="subtle"
        color="gray"
        size="xs"
        leftSection={<LogOut size={14} />}
        loading={logout.isPending}
        onClick={() => logout.mutate()}
      >
        Log out
      </Button>
    );
  }
  return (
    <Button component={NavLink} to="/settings" variant="subtle" size="xs" leftSection={<LogIn size={14} />}>
      Log in to make changes
    </Button>
  );
}

/** The shell: a header with the instance name and live status, a navbar, and the page. */
export function AppLayout() {
  const system = useSystemStatus();
  const { connected } = useEventStream();
  const showDisconnected = useAfterGrace(!connected, DISCONNECTED_GRACE_MS);
  const { pathname } = useLocation();
  const [navOpened, { toggle: toggleNav, close: closeNav }] = useDisclosure(false);
  const [shortcutsOpened, { open: openShortcuts, close: closeShortcuts }] = useDisclosure(false);
  const navigate = useNavigate();
  const instanceName = system.data?.instance_name || 'Vibonomics';

  useShortcuts({
    onNavigate: (to) => {
      void navigate(to);
    },
    onHelp: openShortcuts,
  });

  useEffect(() => {
    closeNav();
  }, [pathname, closeNav]);

  useEffect(() => {
    document.title = documentTitle(pathname, instanceName);
  }, [pathname, instanceName]);

  return (
    <AppShell
      header={{ height: 56 }}
      navbar={{ width: 220, breakpoint: 'sm', collapsed: { mobile: !navOpened } }}
      padding="md"
    >
      <SkipLink />
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger opened={navOpened} onClick={toggleNav} hiddenFrom="sm" size="sm" aria-label="Toggle navigation" />
            <VibonomicsMark size={20} decorative />
            <Text fw={600} truncate>
              {instanceName}
            </Text>
          </Group>
          <Group gap="sm" wrap="nowrap">
            <RefreshIndicator />
            <UnprotectedBadge />
            {showDisconnected && (
              <Tooltip label={`${DISCONNECTED_MESSAGE}. Reconnecting…`}>
                <TipTarget label={`${DISCONNECTED_MESSAGE}. Reconnecting…`}>
                  <Badge color="yellow" variant="light" leftSection={<WifiOff size={12} />} aria-hidden>
                    <Text span visibleFrom="sm" inherit>
                      {DISCONNECTED_MESSAGE}
                    </Text>
                  </Badge>
                </TipTarget>
              </Tooltip>
            )}
            <VisuallyHidden aria-live="polite" role="status">
              {showDisconnected ? DISCONNECTED_MESSAGE : ''}
            </VisuallyHidden>
            <ColorSchemeToggle />
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="xs">
        <AppShell.Section grow>
          {NAV_ITEMS.map(({ to, label, icon: Icon, match }) => (
            <MantineNavLink
              key={to}
              component={NavLink}
              to={to}
              active={match(pathname)}
              label={label}
              onClick={closeNav}
              leftSection={<Icon size={16} />}
            />
          ))}
        </AppShell.Section>
        <AppShell.Section px="xs" py={4}>
          <Button
            variant="subtle"
            color="gray"
            size="xs"
            leftSection={<Keyboard size={14} />}
            rightSection={<Kbd size="xs">?</Kbd>}
            onClick={openShortcuts}
          >
            Keyboard shortcuts
          </Button>
        </AppShell.Section>
        <AppShell.Section px="xs" py={4}>
          <SessionControl />
        </AppShell.Section>
        <AppShell.Section px="sm" py={4}>
          <Text size="xs" c="dimmed">
            {system.data ? `Vibonomics ${system.data.version}` : ' '}
          </Text>
        </AppShell.Section>
      </AppShell.Navbar>

      <AppShell.Main id={MAIN_ID} tabIndex={-1} style={{ outline: 'none' }}>
        <Outlet />
      </AppShell.Main>
      <ShortcutsModal opened={shortcutsOpened} onClose={closeShortcuts} />
    </AppShell>
  );
}
