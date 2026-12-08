import type { ModelRow, UsageProfile } from '../api/types';
import { compactTokens, money } from './format';
import type { EnrichedModel } from './modelTable';

/** Score colour bands: ≥80 green, ≥60 teal, ≥40 yellow, else gray. */
export function scoreColor(value: number): string {
  return value >= 80 ? 'green' : value >= 60 ? 'teal' : value >= 40 ? 'yellow' : 'gray';
}

const CLIENT_NAMES: Record<string, string> = { opencode: 'OpenCode' };

/** The display name of a client that is the only one allowed to call a model, by the id the API sends. */
export function clientName(id: string): string {
  return CLIENT_NAMES[id] ?? id;
}

/** The badge for a model only one client may call, e.g. "OpenCode only". */
export function restrictedLabel(client: string): string {
  return `${clientName(client)} only`;
}

/**
 * The labels `ModelBadges` and `ModelNameCell` draw after a model's name, in order. The table measures
 * them to size the Model column. The discount has its own column and no badge.
 */
export function modelBadgeLabels(row: ModelRow, alsoOnGo = false): string[] {
  const labels: string[] = [];
  if (row.is_new) {
    labels.push('New');
  }
  if (row.new_discount) {
    labels.push('New discount');
  }
  if (row.price_drop) {
    labels.push('Price cut');
  }
  if (row.is_free) {
    labels.push('Free');
  }
  if (row.client_restricted) {
    labels.push(restrictedLabel(row.client_restricted));
  }
  if (!row.active) {
    labels.push('Inactive');
  }
  if (alsoOnGo) {
    labels.push('also on Go');
  }
  return labels;
}

export function discountTooltip(row: ModelRow): string {
  const parts: string[] = [];
  if (row.discount_note) {
    parts.push(row.discount_note);
  }
  if (row.list_price) {
    parts.push(
      `List ${money(row.list_price.input)} / ${money(row.list_price.output)} → now ${money(row.price.input)} / ${money(row.price.output)} per 1M`,
    );
  }
  if (row.discount_until) {
    parts.push(`Until ${row.discount_until}`);
  }
  return parts.join(' · ') || 'Discounted';
}

/** Whether the model takes images as input. */
export function acceptsImages(row: Pick<ModelRow, 'input_modalities'>): boolean {
  return row.input_modalities.includes('image');
}

/** "anthropic · 1M ctx · tools · reasoning · images" */
export function modelSubline(row: ModelRow): string {
  const parts: string[] = [];
  if (row.creator) {
    parts.push(row.creator);
  }
  if (row.context_length) {
    parts.push(`${compactTokens(row.context_length)} ctx`);
  }
  if (row.tool_call) {
    parts.push('tools');
  }
  if (row.reasoning) {
    parts.push('reasoning');
  }
  if (acceptsImages(row)) {
    parts.push('images');
  }
  return parts.join(' · ');
}

export function taskCostExplanation(model: EnrichedModel, profile: UsageProfile): string {
  const tokens = `${compactTokens(profile.task_input_tokens)} in + ${compactTokens(profile.task_output_tokens)} out`;
  const estimate = `Estimated for "${profile.name}" (${tokens}): ${money(model.estimatedTaskCost)}.`;
  switch (model.taskCostSource) {
    case 'measured':
      return `Measured by Vibonomics tests: average ${money(model.taskCost)} per task over ${model.row.test?.tasks ?? 0} tasks. ${estimate}`;
    case 'reported':
      return `Reported by benchmark sources (median cost per task): ${money(model.taskCost)}. ${estimate}`;
    case 'estimated':
      return estimate;
    default:
      return 'Prices unknown';
  }
}

/** What each $/task source means, for the label beside the figure. */
export const TASK_COST_SOURCES = {
  measured: 'measured by your tests',
  reported: 'reported by benchmarks',
  estimated: 'estimated from the usage profile',
} as const;

/** The value index explained: the raw figure, the scale, and how a free model is costed. */
export function valueExplanation(model: EnrichedModel): string {
  const basis =
    model.assumedFreeCost !== null
      ? ` Free models are costed at ${money(model.assumedFreeCost)}/1M for this ranking (Settings › Scoring).`
      : '';
  const raw = `${model.value === null ? '—' : valuePoints(model.value)} score points per $ per task`;
  if (model.valueIndex === null) {
    return `${raw}.${basis}`;
  }
  return `${raw}: value index ${Math.round(model.valueIndex)} of 100, on a log scale among the rows shown.${basis}`;
}

/** "3 sources", for the score's tooltip and the details. */
export function sourcesLabel(count: number): string {
  return `${count} source${count === 1 ? '' : 's'}`;
}

/** Score points per dollar, readable at any size: 10,596 rather than 10595.9, 4.2 rather than 4. */
export function valuePoints(value: number): string {
  return value >= 100 ? Math.round(value).toLocaleString() : value.toFixed(1);
}

/** "5 tasks", or "5 of 11 graded" when some calls errored (rate limits, refused calls) and got no grade. */
export function gradedHint(tasks: number, errors = 0): string {
  return errors > 0 ? `${tasks} of ${tasks + errors} graded` : `${tasks} tasks`;
}
