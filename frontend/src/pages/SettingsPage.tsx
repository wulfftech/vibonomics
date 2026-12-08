import { SegmentedControl, Stack, Title } from '@mantine/core';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { useProviders } from '../api/providers';
import { useCanChange } from '../api/system';
import { LoginCard } from '../components/LoginScreen';
import { movedTo } from './settings/moved';
import { BenchmarksSection } from './settings/BenchmarksSection';
import { GeneralSection } from './settings/GeneralSection';
import { ProvidersSection } from './settings/ProvidersSection';
import { RefreshSection } from './settings/RefreshSection';
import { ScoringSection } from './settings/ScoringSection';
import { SubscriptionSection } from './settings/SubscriptionSection';
import { TestingSection } from './settings/TestingSection';

const SECTIONS = [
  { value: 'providers', label: 'Providers' },
  { value: 'benchmarks', label: 'Benchmarks' },
  { value: 'scoring', label: 'Scoring' },
  { value: 'refresh', label: 'Refresh' },
  { value: 'testing', label: 'Testing' },
  { value: 'general', label: 'General' },
] as const;

/**
 * Settings that belong to one kind of provider, beyond its keys. Each gets a tab in a second row under Providers once a
 * provider of that type is configured, so the row only names what this instance has.
 */
/**
 * Pages for one provider's extra settings. `always` keeps a page in the row when no provider of its type is
 * configured: the Claude subscription takes status-line snapshots with no Anthropic provider at all.
 */
const PROVIDER_PAGES = [{ value: 'claude', label: 'Claude subscription', type: 'anthropic', always: true }] as const;

const ALL_PROVIDERS = 'all';

type Section = (typeof SECTIONS)[number]['value'];

export function SettingsPage() {
  const { section, sub } = useParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const canChange = useCanChange();
  const providers = useProviders(canChange);
  const active: Section = SECTIONS.find((s) => s.value === section)?.value ?? 'providers';
  const configured = new Set((providers.data ?? []).map((p) => p.type));
  // A page asked for by its address is shown, and keeps its tab, even before the providers have loaded.
  const pages = PROVIDER_PAGES.filter((p) => p.always || configured.has(p.type) || p.value === sub);
  const providerTab = pages.find((p) => p.value === sub)?.value ?? ALL_PROVIDERS;

  const moved = movedTo(section, sub, search);
  if (moved !== null) {
    return <Navigate to={moved} replace />;
  }

  // A visitor to an instance that is open to read has no business here: every control on these pages changes
  // something, and they would only meet a 401.
  if (!canChange) {
    return (
      <Stack gap="lg">
        <Title order={1} size="h2">
          Settings
        </Title>
        <LoginCard note="Settings are password protected. The rest of Vibonomics is open to read." />
      </Stack>
    );
  }

  return (
    <Stack gap="lg">
      <Title order={1} size="h2">
        Settings
      </Title>
      <Stack gap="xs" align="flex-start" style={{ maxWidth: '100%' }}>
        <SegmentedControl
          value={active}
          onChange={(value) => {
            void navigate(`/settings/${value}`);
          }}
          data={SECTIONS.map((s) => ({ ...s }))}
          aria-label="Settings section"
          style={{ maxWidth: '100%', overflowX: 'auto' }}
        />
        {active === 'providers' && pages.length > 0 && (
          <SegmentedControl
            size="xs"
            value={providerTab}
            onChange={(value) => {
              void navigate(value === ALL_PROVIDERS ? '/settings/providers' : `/settings/providers/${value}`);
            }}
            data={[
              { value: ALL_PROVIDERS, label: 'All providers' },
              ...pages.map((p) => ({ value: p.value, label: p.label })),
            ]}
            aria-label="Provider settings"
            style={{ maxWidth: '100%', overflowX: 'auto' }}
          />
        )}
      </Stack>
      {active === 'providers' && providerTab === ALL_PROVIDERS && <ProvidersSection />}
      {active === 'providers' && providerTab === 'claude' && <SubscriptionSection />}
      {active === 'benchmarks' && <BenchmarksSection />}
      {active === 'scoring' && <ScoringSection />}
      {active === 'refresh' && <RefreshSection />}
      {active === 'testing' && <TestingSection />}
      {active === 'general' && <GeneralSection />}
    </Stack>
  );
}
