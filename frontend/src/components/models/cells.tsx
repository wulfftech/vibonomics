import { Badge, Group, Progress, Stack, Text, VisuallyHidden } from '@mantine/core';
import { Calculator, FlaskConical, ReceiptText } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ModelRow, UsageProfile } from '../../api/types';
import { DASH, discountLabel, money } from '../../lib/format';
import type { CostSource, EnrichedModel } from '../../lib/modelTable';
import {
  clientName,
  discountTooltip,
  modelSubline,
  restrictedLabel,
  scoreColor,
  sourcesLabel,
  TASK_COST_SOURCES,
  taskCostExplanation,
  valueExplanation,
} from '../../lib/modelText';
import { blendedColor, profileFormula } from '../../lib/pricing';
import { providerColor } from '../../lib/providerColors';
import { tone } from '../../lib/tone';
import { ProviderDot } from '../ProviderDot';
import { Tip } from './Tip';

export const OWN_TEST_NOTE = 'From your own tests, not third-party benchmarks';
/** The composite still blends in intelligence, so its mark says which parts are the model's own. */
export const OWN_TEST_COMPOSITE_NOTE = 'Coding and agentic are from your own tests, not third-party benchmarks';

/**
 * Marks a score that is Vibonomics's own test result rather than a blend with third-party benchmarks (Settings →
 * Scoring → Prefer my own test scores). An icon, not a column or a coloured number: the figure keeps its score colour.
 */
export function OwnTestMark({ label = OWN_TEST_NOTE, size = 12 }: { label?: string; size?: number }) {
  return (
    <Tip label={label}>
      <span role="img" aria-label={label} style={{ display: 'inline-flex', color: tone('grape') }}>
        <FlaskConical size={size} aria-hidden />
      </span>
    </Tip>
  );
}

export function ScoreNumber({
  value,
  bold = false,
  ownTest = false,
}: {
  value: number | null | undefined;
  bold?: boolean;
  /** This score is the model's own test result, see `OwnTestMark`. */
  ownTest?: boolean;
}) {
  if (value === null || value === undefined) {
    return (
      <Text size="sm" c="dimmed">
        {DASH}
      </Text>
    );
  }
  const number = (
    <Text size="sm" fw={bold ? 700 : 500} style={{ color: tone(scoreColor(value)) }} span>
      {Math.round(value)}
    </Text>
  );
  return ownTest ? (
    <Group gap={4} wrap="nowrap">
      {number}
      <OwnTestMark />
    </Group>
  ) : (
    number
  );
}

/** The badges after a model's name: New, New discount, Price cut, Free, OpenCode only, Inactive. Keep `modelBadgeLabels` in step. */
export function ModelBadges({ row }: { row: ModelRow }) {
  return (
    <>
      {row.is_new && (
        <Badge size="xs" color="blue" variant="light" style={{ flex: 'none' }}>
          New
        </Badge>
      )}
      {row.new_discount && (
        <Badge size="xs" color="orange" variant="light" style={{ flex: 'none' }}>
          New discount
        </Badge>
      )}
      {row.price_drop && (
        <Tip label="The price dropped recently" style={{ flex: 'none' }}>
          <Badge size="xs" color="teal" variant="light">
            Price cut
          </Badge>
        </Tip>
      )}
      {row.is_free && (
        <Badge size="xs" color="green" variant="light" style={{ flex: 'none' }}>
          Free
        </Badge>
      )}
      {row.client_restricted && (
        <Tip
          maw={320}
          style={{ flex: 'none' }}
          label={`Only ${clientName(row.client_restricted)} can call this free model; others get HTTP 403. Paid models and Go work anywhere.`}
        >
          {/* Pink text (shade 8 in light, 4 in dark) clears 4.5:1 on its own tint in both schemes; orange and red do not. */}
          <Badge size="xs" color="pink" variant="light" style={{ color: tone('pink') }}>
            {restrictedLabel(row.client_restricted)}
          </Badge>
        </Tip>
      )}
      {!row.active && (
        <Tip label="No longer listed by the provider" style={{ flex: 'none' }}>
          <Badge size="xs" color="gray" variant="light">
            Inactive
          </Badge>
        </Tip>
      )}
    </>
  );
}

/**
 * The Model cell: the provider dot, the name and its badges, then the model id in monospace with the row's actions
 * (copy, config) and the meta line. The dot is here as well as in the Provider column because this column stays
 * pinned while the rest scroll sideways.
 */
export function ModelNameCell({
  row,
  alsoOnGo = false,
  actions,
}: {
  row: ModelRow;
  alsoOnGo?: boolean;
  /** Buttons drawn right after the id. */
  actions?: ReactNode;
}) {
  const meta = modelSubline(row);
  return (
    <Stack gap={2} miw={0}>
      {/* In a narrow column (a phone) the name takes up to 2 lines and the badges wrap below it: cut to one line,
          "Nemotron 3.5 Lightning" and "Nemotron 3 Ultra" both read "Nemotron …". */}
      <Group gap={6} wrap="wrap" miw={0} style={{ rowGap: 2 }}>
        {/* The dot stays on the name's first line rather than on a line of its own. */}
        <Group gap={6} wrap="nowrap" align="flex-start" miw={0} style={{ flex: '0 1 auto' }}>
          <span style={{ display: 'flex', flex: 'none', paddingTop: 6 }}>
            <ProviderDot type={row.provider_type} />
          </span>
          <Text size="sm" fw={500} lineClamp={2} title={row.name} style={{ minWidth: 0 }}>
            {row.name}
          </Text>
        </Group>
        <ModelBadges row={row} />
        {alsoOnGo && (
          <Tip
            maw={320}
            style={{ flex: 'none' }}
            label="Also on OpenCode Go: same rate, but metered against your Go allowance instead of billed."
          >
            <Badge size="xs" color={providerColor('opencode-go')} variant="light">
              also on Go
            </Badge>
          </Tip>
        )}
      </Group>
      <Group gap={2} wrap="nowrap" miw={0} h={18}>
        <Text ff="monospace" size="xs" truncate="end" title={row.model_id} style={{ flex: '0 1 auto', minWidth: 0 }}>
          {row.model_id}
        </Text>
        {actions}
        {meta && (
          <Text size="xs" c="dimmed" truncate="end" ml={6} style={{ flex: '1 1 0', minWidth: 0 }}>
            {meta}
          </Text>
        )}
      </Group>
    </Stack>
  );
}

export function PriceTooltipBody({ model, profile }: { model: EnrichedModel; profile: UsageProfile }) {
  const { price } = model.row;
  return (
    <Stack gap={2}>
      <Text size="xs">Input {money(price.input)}</Text>
      <Text size="xs">Output {money(price.output)}</Text>
      <Text size="xs">Cache read {money(price.cache_read)}</Text>
      <Text size="xs">Cache write {money(price.cache_write)}</Text>
      <Text size="xs" mt={4}>
        {profile.name}: {profileFormula(profile)}
      </Text>
      {model.listBlended !== null && <Text size="xs">List price blended: {money(model.listBlended)}</Text>}
    </Stack>
  );
}

/** The blended price in its band colour, with the list price after it when a discount applies. */
export function BlendedFigure({ model }: { model: EnrichedModel }) {
  if (model.blended === null) {
    return (
      <Text size="sm" c="dimmed">
        {DASH}
      </Text>
    );
  }
  return (
    <Group gap={4} wrap="nowrap">
      <Text size="sm" fw={600} style={{ color: blendedColor(model.blended, model.row.is_free) }}>
        {model.row.is_free ? 'Free' : money(model.blended)}
      </Text>
      {model.listBlended !== null && model.listBlended > model.blended && (
        <Text size="xs" c="dimmed">
          ({money(model.listBlended)})
        </Text>
      )}
    </Group>
  );
}

export function BlendedCell({ model, profile }: { model: EnrichedModel; profile: UsageProfile }) {
  if (model.blended === null) {
    return <BlendedFigure model={model} />;
  }
  return (
    <Tip label={<PriceTooltipBody model={model} profile={profile} />}>
      <BlendedFigure model={model} />
    </Tip>
  );
}

/** The discount percentage in its own column, with the pricing note in a tooltip. */
export function DiscountCell({ row }: { row: ModelRow }) {
  if (!row.discount) {
    return (
      <Text size="sm" c="dimmed">
        {DASH}
      </Text>
    );
  }
  return (
    <Tip label={discountTooltip(row)} maw={320}>
      <Badge size="sm" variant="light" color="green">
        {discountLabel(row.discount)}
      </Badge>
    </Tip>
  );
}

const COST_ICONS = {
  measured: FlaskConical,
  reported: ReceiptText,
  estimated: Calculator,
} as const;

/** The source icon of a $/task figure, in the colour the table and the details agree on. */
export function TaskCostIcon({ source, size = 12 }: { source: CostSource; size?: number }) {
  const Icon = COST_ICONS[source];
  return (
    <Icon
      size={size}
      aria-hidden
      style={{
        flex: 'none',
        color:
          source === 'measured' ? tone('grape') : source === 'reported' ? tone('blue') : 'var(--mantine-color-dimmed)',
      }}
    />
  );
}

/** The $/task figure with its source icon: the same in the table and in the model details. */
export function TaskCostFigure({ model, size = 'sm' }: { model: EnrichedModel; size?: 'sm' | 'xl' }) {
  if (model.taskCost === null || model.taskCostSource === null) {
    return (
      <Text size={size} c="dimmed" fw={size === 'xl' ? 700 : undefined}>
        {DASH}
      </Text>
    );
  }
  return (
    <Group gap={4} wrap="nowrap">
      <TaskCostIcon source={model.taskCostSource} size={size === 'xl' ? 16 : 12} />
      <Text size={size} fw={size === 'xl' ? 700 : undefined}>
        {money(model.taskCost)}
      </Text>
      <VisuallyHidden>{TASK_COST_SOURCES[model.taskCostSource]}</VisuallyHidden>
    </Group>
  );
}

export function TaskCostCell({ model, profile }: { model: EnrichedModel; profile: UsageProfile }) {
  if (model.taskCost === null || model.taskCostSource === null) {
    return <TaskCostFigure model={model} />;
  }
  return (
    <Tip label={taskCostExplanation(model, profile)} maw={300}>
      <TaskCostFigure model={model} />
    </Tip>
  );
}

export function CompositeCell({ row }: { row: ModelRow }) {
  const { composite, source_count: sources, own_test: ownTest, own_test_preferred: preferred } = row.scores;
  if (composite === null || composite === undefined) {
    return (
      <Text size="sm" c="dimmed">
        {DASH}
      </Text>
    );
  }
  return (
    <Group gap={6} wrap="nowrap">
      <Tip label={`Composite of ${sourcesLabel(sources)}`}>
        <Group gap={4} wrap="nowrap">
          <ScoreNumber value={composite} bold />
          <Text size="xs" c="dimmed" span>
            {sources} src
          </Text>
        </Group>
      </Tip>
      {preferred && <OwnTestMark label={OWN_TEST_COMPOSITE_NOTE} />}
      {ownTest !== null && ownTest !== undefined && (
        <Tip label="Average score in Vibonomics's own tests">
          <Badge size="xs" color="grape" variant="light">
            tested {Math.round(ownTest)}
          </Badge>
        </Tip>
      )}
    </Group>
  );
}

/** The value index with its bar, coloured by grade. */
export function ValueFigure({ model }: { model: EnrichedModel }) {
  if (model.valueIndex === null) {
    return (
      <Text size="sm" c="dimmed">
        {DASH}
      </Text>
    );
  }
  const index = Math.round(model.valueIndex);
  return (
    <Stack gap={3} w={64}>
      <Text size="sm" fw={500} lh={1}>
        {index}
      </Text>
      <Progress value={index} size={3} color={scoreColor(index)} aria-label={`Value index ${index}`} />
    </Stack>
  );
}

export function ValueCell({ model }: { model: EnrichedModel }) {
  if (model.valueIndex === null) {
    return <ValueFigure model={model} />;
  }
  return (
    <Tip label={valueExplanation(model)} maw={320}>
      <ValueFigure model={model} />
    </Tip>
  );
}
