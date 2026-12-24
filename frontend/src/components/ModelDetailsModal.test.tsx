import { MantineProvider } from '@mantine/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ModelDetail, ModelRow, UsageProfile } from '../api/types';
import { money } from '../lib/format';
import { enrichModels } from '../lib/modelTable';
import { gradedHint } from '../lib/modelText';
import { tone } from '../lib/tone';
import { FreeTerms, ModelDetailsModal, ScoreCard, TestsTab } from './ModelDetailsModal';
import { OWN_TEST_COMPOSITE_NOTE, OWN_TEST_NOTE } from './models/cells';

// What the detail query returns for the open model. With no id it is disabled, so it holds nothing and is pending.
let loaded: ModelDetail | undefined;
vi.mock('../api/models', () => ({
  useModelDetail: (id: number | null) =>
    id === null
      ? { data: undefined, isPending: true, isError: false }
      : { data: loaded, isPending: false, isError: false },
}));
vi.mock('./SnippetTabs', () => ({ SnippetTabs: () => null }));

// A result that was not graded has a placeholder score of 0. It must read as a dash, not as a zero the
// model earned: the run summary already does this, and this tab has to agree with it.
const detail = {
  row: { test: null },
  tests: [
    {
      run_id: 7,
      task_id: 'instr-json',
      category: 'instruction',
      status: 'passed',
      score: 100,
      created_at: '2026-10-27T22:42:15Z',
    },
    {
      run_id: 7,
      task_id: 'tool-pick',
      category: 'tools',
      status: 'error',
      score: 0,
      created_at: '2026-10-27T22:42:16Z',
    },
    {
      run_id: 7,
      task_id: 'agentic-fix-mean',
      category: 'agentic',
      status: 'ungraded',
      score: 0,
      created_at: '2026-10-27T22:42:17Z',
    },
    {
      run_id: 7,
      task_id: 'acc-context',
      category: 'accuracy',
      status: 'failed',
      score: 0,
      created_at: '2026-10-27T22:42:18Z',
    },
  ],
} as unknown as ModelDetail;

function scoreCell(taskId: string): string {
  const row = screen.getByText(taskId).closest('tr');
  if (!row) throw new Error(`no row for ${taskId}`);
  return within(row).getAllByRole('cell')[3].textContent ?? '';
}

describe('TestsTab', () => {
  it('shows a score only for graded results', () => {
    render(
      <MantineProvider>
        <TestsTab detail={detail} />
      </MantineProvider>,
    );
    expect(scoreCell('instr-json')).toBe('100');
    expect(scoreCell('acc-context')).toBe('0'); // failed is a real zero
    expect(scoreCell('tool-pick')).not.toBe('0'); // errored: no grade
    expect(scoreCell('agentic-fix-mean')).not.toBe('0'); // ungraded: no grade
  });
});

describe('ScoreCard', () => {
  it('colours the score with tone(), so it clears AA in both schemes', () => {
    render(
      <MantineProvider>
        <ScoreCard label="Composite" value={85} />
        <ScoreCard label="Coding" value={45} />
      </MantineProvider>,
    );
    expect(screen.getByText('85').getAttribute('style') ?? '').toContain(tone('green'));
    expect(screen.getByText('45').getAttribute('style') ?? '').toContain(tone('yellow'));
  });
});

// OpenCode's free models: which client may call them, and what the docs say happens to your prompts.
function termsDetail(over: Record<string, unknown>, dataUse: string | null): ModelDetail {
  return {
    row: { provider_type: 'opencode', client_restricted: null, ...over },
    data_use: dataUse,
  } as unknown as ModelDetail;
}

function renderTerms(detail: ModelDetail) {
  return render(
    <MantineProvider>
      <FreeTerms detail={detail} />
    </MantineProvider>,
  );
}

describe('FreeTerms', () => {
  it('says plainly that a free OpenCode model works only in the OpenCode client, and what it does with your data', () => {
    renderTerms(
      termsDetail(
        { client_restricted: 'opencode' },
        'During its free period, collected data may be used to improve the model.',
      ),
    );
    expect(screen.getByText('Who can call it')).toBeTruthy();
    expect(screen.getByText(/Only the OpenCode client\. Others get HTTP 403/)).toBeTruthy();
    expect(screen.getByText('Your data')).toBeTruthy();
    expect(screen.getByText(/collected data may be used to improve the model/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /OpenCode's model docs/ }).getAttribute('href')).toBe(
      'https://opencode.ai/v2/docs/console/models/',
    );
  });

  it('gives a model with a data note but no restriction (a Go free model) only the data note', () => {
    renderTerms(
      termsDetail(
        { provider_type: 'opencode-go' },
        'Your data is not used for training. It is retained for 30 days for safety reasons.',
      ),
    );
    expect(screen.queryByText('Who can call it')).toBeNull();
    expect(screen.getByText(/retained for 30 days/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /OpenCode's model docs/ }).getAttribute('href')).toBe(
      'https://opencode.ai/v2/docs/console/go/',
    );
  });

  it('draws nothing for a model with neither', () => {
    renderTerms(termsDetail({}, null));
    expect(screen.queryByText('Free model terms')).toBeNull();
  });
});

describe('ModelDetailsModal, closing', () => {
  loaded = {
    row: {
      id: 1,
      name: 'Alpha',
      model_id: 'acme/alpha',
      provider_type: 'openrouter',
      provider_name: 'OpenRouter',
      input_modalities: ['text'],
      price: { input: 3, output: 15, cache_read: null, cache_write: null },
      list_price: null,
      discount: null,
      pricing_source: 'test',
      first_seen: '2026-01-01T00:00:00Z',
      scores: {},
    },
    description: null,
    tests: [],
  } as unknown as ModelDetail;

  it('keeps the last model on screen while it fades out, instead of flashing "Loading…"', () => {
    const modal = (modelId: number | null) => (
      <MantineProvider>
        <ModelDetailsModal
          modelId={modelId}
          profile={undefined}
          onChangeModel={() => undefined}
          onClose={() => undefined}
        />
      </MantineProvider>
    );
    const { rerender } = render(modal(1));
    expect(screen.getByText('Prices per 1M tokens')).toBeInTheDocument();

    rerender(modal(null));
    expect(screen.getByText('Prices per 1M tokens')).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });
});

describe('ModelDetailsModal, scores', () => {
  function scoresDetail(preferred: boolean): ModelDetail {
    return {
      row: {
        id: 1,
        name: 'Alpha',
        model_id: 'acme/alpha',
        provider_type: 'openrouter',
        provider_name: 'OpenRouter',
        input_modalities: ['text'],
        price: { input: 3, output: 15, cache_read: null, cache_write: null },
        list_price: null,
        discount: null,
        pricing_source: 'test',
        first_seen: '2026-01-01T00:00:00Z',
        reported_cost_per_task: null,
        scores: {
          intelligence: 60,
          coding: 81,
          agentic: 81,
          composite: 74,
          own_test: 81,
          own_test_preferred: preferred,
          source_count: 3,
        },
      },
      description: null,
      tests: [],
      metrics: [],
      attributions: [],
      reported_cost_sources: [],
    } as unknown as ModelDetail;
  }

  it('shows an endpoint uptime as the percentage OpenRouter reports, also when it is below 1', async () => {
    loaded = {
      ...scoresDetail(false),
      other_offers: [],
      endpoints: [
        { provider: 'Down', tag: 'down', uptime_1d: 0.9 },
        { provider: 'Up', tag: 'up', uptime_1d: 99.5 },
      ],
    };
    render(
      <MantineProvider>
        <ModelDetailsModal modelId={1} profile={undefined} onChangeModel={() => undefined} onClose={() => undefined} />
      </MantineProvider>,
    );
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Providers' }));
    expect(screen.getByText('0.9%')).toBeInTheDocument();
    expect(screen.getByText('99.5%')).toBeInTheDocument();
  });

  async function openScores(preferred: boolean) {
    loaded = scoresDetail(preferred);
    render(
      <MantineProvider>
        <ModelDetailsModal modelId={1} profile={undefined} onChangeModel={() => undefined} onClose={() => undefined} />
      </MantineProvider>,
    );
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Scores' }));
  }

  it('marks the coding, agentic and composite cards of a model scored from your own tests', async () => {
    await openScores(true);
    expect(screen.getAllByRole('img', { name: OWN_TEST_NOTE })).toHaveLength(2);
    expect(screen.getAllByRole('img', { name: OWN_TEST_COMPOSITE_NOTE })).toHaveLength(1);
    // intelligence is still computed from the benchmarks, so its card carries no mark
    expect(
      within(screen.getByText('Intelligence').closest('.mantine-Card-root') as HTMLElement).queryByRole('img'),
    ).toBeNull();
  });

  it('says nothing of the sort for a model that blends its tests with the benchmarks', async () => {
    await openScores(false);
    expect(screen.getByText('Coding')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });
});

describe('ModelDetailsModal, the answer strip', () => {
  const agentic: UsageProfile = {
    id: 'agentic',
    name: 'Agentic',
    input_weight: 3,
    output_weight: 1,
    cache_hit_rate: 0,
    task_input_tokens: 30_000,
    task_output_tokens: 10_000,
  };
  const row = {
    id: 9,
    name: 'Reported',
    model_id: 'acme/reported',
    provider_id: 1,
    provider_type: 'openrouter',
    provider_name: 'OpenRouter',
    creator: 'acme',
    canonical_id: null,
    context_length: 128_000,
    max_output: 8192,
    input_modalities: ['text'],
    tool_call: true,
    reasoning: false,
    open_weights: false,
    release_date: null,
    price: { input: 3, output: 15, cache_read: null, cache_write: null },
    list_price: null,
    discount: null,
    is_free: false,
    pricing_source: 'test',
    first_seen: '2026-01-01T00:00:00Z',
    active: true,
    testable: true,
    scores: {
      intelligence: 60,
      coding: 70,
      agentic: 80,
      composite: 72,
      own_test: null,
      own_test_preferred: false,
      source_count: 3,
    },
    reported_cost_per_task: 0.42,
    test: null,
  } as unknown as ModelRow;

  it('shows the same $/task and source as the table, with the profile estimate as a second line', () => {
    loaded = {
      row,
      description: null,
      tests: [],
      metrics: [],
      attributions: [],
      reported_cost_sources: [],
    } as unknown as ModelDetail;
    const ranked = enrichModels([row], agentic);
    render(
      <MantineProvider>
        <ModelDetailsModal
          modelId={9}
          profile={agentic}
          rankedModels={ranked}
          onChangeModel={() => undefined}
          onClose={() => undefined}
        />
      </MantineProvider>,
    );
    // The table's figure: reported by benchmarks, not the estimate ((30k × 3 + 10k × 15) / 1M = $0.24).
    expect(ranked[0].taskCost).toBe(0.42);
    expect(screen.getByText(money(0.42))).toBeInTheDocument();
    expect(screen.getAllByText('reported by benchmarks').length).toBeGreaterThan(0);
    expect(screen.getByText(`estimate from token profile: ${money(0.24)}`)).toBeInTheDocument();
    expect(screen.getByText('composite of 3 sources')).toBeInTheDocument();
    expect(screen.getByText('Value index')).toBeInTheDocument();
  });
});

describe('gradedHint', () => {
  it('says how many tasks were graded out of those tried when some errored', () => {
    expect(gradedHint(5, 6)).toBe('5 of 11 graded');
    expect(gradedHint(5, 0)).toBe('5 tasks');
    expect(gradedHint(5)).toBe('5 tasks');
  });
});
